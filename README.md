# Minas Tchê — Central Operacional IA (Demo)

Dashboard executivo de demonstração desenvolvido pela **ROV Soluções Inteligentes** para a **Minas Tchê** (Uberlândia, MG).

## Regras Operacionais Refletidas no Painel
- **0% Delivery — 100% Retirada no Balcão**
- **Pagamento exclusivo na maquininha Stone, na retirada**
- **Sistema Yunes isolado atrás de adapter mockado** (`src/lib/adapters/yunes.ts`) enquanto a API oficial não é confirmada
- **Coexistência WhatsApp** no mesmo número oficial da loja (redução de até 4h de espera para ~18s médios no pico da sexta-feira)
- **Estoque & Compras (Fase 2)**: o agente **sugere**, nunca compra automaticamente — aprovação explícita do **Geison** ou **Lucas**

## Marcações de Dados Simulados
- `[PREENCHER]`: sabores, preços de cardápio, fornecedores, custos unitários e credenciais de produção da Yunes/Stone.
- `[CONFIRMAR]`: confirmar na implantação se o consumo de rodízio no salão passa pela Yunes para compor a baixa de estoque.

## Desenvolvimento Local

```bash
npm install
npm run dev
```

## Build e Verificação

```bash
npx tsc --noEmit
npm run lint
npm run build
npm run start
```

Configurado na raiz do repositório com `vercel.json` (`{ "framework": "nextjs" }`) para deploy direto na Vercel.
