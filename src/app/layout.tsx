import type { Metadata } from 'next';
import { Bricolage_Grotesque, JetBrains_Mono, Plus_Jakarta_Sans } from 'next/font/google';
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
  title: 'Minas Tchê • Central Operacional IA | ROV Soluções Inteligentes',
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
      className={`${bricolage.variable} ${jakarta.variable} ${jetbrains.variable} h-full antialiased`}
    >
      <body className="min-h-full bg-[#F7F5F0] text-[#181512] font-sans selection:bg-[#B82914]/15 selection:text-[#181512]">
        {children}
      </body>
    </html>
  );
}
