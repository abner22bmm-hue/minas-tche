import type { Metadata } from 'next';
import { Bricolage_Grotesque, JetBrains_Mono, Plus_Jakarta_Sans } from 'next/font/google';
import { ThemeProvider } from '@/components/ThemeProvider';
import { IntroShell } from '@/components/intro/IntroGate';
import { THEME_PREHYDRATION_SCRIPT } from '@/lib/theme';
import { INTRO_PREHYDRATION_SCRIPT } from '@/lib/intro';
import './globals.css';

const bricolage = Bricolage_Grotesque({
  variable: '--font-bricolage',
  subsets: ['latin'],
  weight: ['500', '600', '700', '800'],
  display: 'swap',
});

const jakarta = Plus_Jakarta_Sans({
  variable: '--font-jakarta',
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  display: 'swap',
});

const jetbrains = JetBrains_Mono({
  variable: '--font-jetbrains',
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Minas Tchê • Central operacional IA | ROV Soluções Inteligentes',
  description:
    'Painel executivo de demonstração da operação Minas Tchê em Uberlândia (MG): atendimento WhatsApp em coexistência, pedidos 100% retirada no balcão, pagamento Stone, estoque FEFO e evolução da automação.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="pt-BR"
      suppressHydrationWarning
      className={`${bricolage.variable} ${jakarta.variable} ${jetbrains.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_PREHYDRATION_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: INTRO_PREHYDRATION_SCRIPT }} />
      </head>
      <body className="min-h-full bg-bg-page text-text-primary font-sans selection:bg-accent-solid/15 selection:text-text-primary">
        <ThemeProvider>
          <IntroShell>{children}</IntroShell>
        </ThemeProvider>
      </body>
    </html>
  );
}
