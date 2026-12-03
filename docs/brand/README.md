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

## Som da animação de entrada
| Item | Valor |
|---|---|
| Arquivo | `public/assets/intro-sizzle.mp3` (MP3 96 kbps, 44,1 kHz, estéreo, 1,28 s, ~16 KB) |
| Origem | Epidemic Sound, via Higgsfield: "Water, Steam, Sizzle On Hot Metal Plate 02" (`epidemic_sound:2a085a79-8804-4702-bf72-ba6df484bd32`) |
| Licença | Uso no painel confirmado pelo responsável do projeto em 03/12/2026 |
| Tratamento | Corte do silêncio inicial, fade-in de 5 ms, fade-out exponencial de 0,85 s a 1,23 s, volume −6,3 dB (−16,9 LUFS, pico −5,2 dBFS) |

**Sincronia:** o ataque do chiado começa ~10 ms após o início do arquivo e o pico fica em ~350 ms. Dispare o som **no mesmo frame** da troca de cor; não é preciso compensar atraso.
