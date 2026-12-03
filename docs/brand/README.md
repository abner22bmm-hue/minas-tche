# Marca Minas Tchê

Logo redesenhada em vetor a partir do PNG oficial (`minas-tche-logo-referencia.png`).
Sobreposição com o original: 98,6% (diferenças só de serrilhado de borda, abaixo de 1 px).

## Arquivos
| Arquivo | Uso |
|---|---|
| `public/brand/minas-tche-logo.svg` | Logo completa: anel de texto + monograma MT |
| `public/brand/minas-tche-monograma.svg` | Só o MT (sidebar, favicon, ícones) |
| `docs/brand/estados-da-animacao.png` | Prévia dos dois estados da animação de entrada |
| `scripts/vetorizar-logo.py` | Regera os SVGs a partir de um PNG (só numpy + Pillow) |

## Estrutura do SVG da logo
- `viewBox="-200 -200 400 400"`: o **centro do anel é (0,0)**, então `rotate()` no grupo gira em volta do centro exato.
- `#ring`: anel "MINAS TCHÊ • RESTAURANTE & PIZZARIA •" (42 contornos, `fill-rule="evenodd"`).
- `#monogram`: o MT como **um único contorno de 44 vértices**, todos retos. Serve tanto para preencher (`fill`) quanto para só contornar (`fill="none"` + `stroke`) e para animar o desenho do traço (`stroke-dasharray` / `getTotalLength()`).
- As cores vêm de `currentColor`: defina `color` no CSS.

## Cores da marca (medidas no PNG)
| Cor | Hex | Observação |
|---|---|---|
| Vermelho Minas Tchê | `#D84B37` | Fundo da logo. Branco sobre ele: 4,22:1 (ok para títulos grandes, não para texto pequeno) |
| Preto Minas Tchê | `#232323` | Monograma e anel |

O vermelho da marca é diferente do `--color-accent-solid` do DESIGN.md (`#B82914`), que é mais escuro para passar contraste AA em botões e texto.

## Regerar
```bash
python3 -I scripts/vetorizar-logo.py docs/brand/minas-tche-logo-referencia.png public/brand
```
