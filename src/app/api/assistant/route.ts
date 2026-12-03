import { AssistantRequestSchema, resolveAssistantProvider } from '@/lib/ai/provider';

/**
 * Route Handler do assistente embutido no painel.
 * - Usa exclusivamente POST (nunca cacheado no Next.js 16.5 com cacheComponents: true).
 * - Valida o payload sem PII com Zod.
 * - Sem provedor real configurado via env, opera automaticamente com MockAssistantProvider.
 */
export async function POST(request: Request): Promise<Response> {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return Response.json(
      { error: 'Corpo JSON inválido na chamada ao assistente.' },
      { status: 400 }
    );
  }

  const parsed = AssistantRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return Response.json(
      {
        error: 'Payload inválido para o assistente.',
        details: parsed.error.issues.map((i) => i.message),
      },
      { status: 400 }
    );
  }

  if (parsed.data.simulateError) {
    return Response.json(
      {
        error:
          'Sem resposta do provedor do assistente neste teste. Nenhuma ação operacional foi executada — tente novamente.',
      },
      { status: 503 }
    );
  }

  const provider = resolveAssistantProvider();
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const event of provider.streamResponse(parsed.data)) {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        }
      } catch {
        const errorEvent = {
          type: 'error',
          message:
            'Falha inesperada durante a transmissão da resposta. Nenhuma ação foi executada.',
        };
        controller.enqueue(encoder.encode(`${JSON.stringify(errorEvent)}\n`));
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}
