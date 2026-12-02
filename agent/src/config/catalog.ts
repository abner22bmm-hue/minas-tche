/**
 * Cardápio mockado realista para o Minas Tchê (Uberlândia - MG).
 * ATENÇÃO: Todos os sabores, preços, tamanhos, bordas, adicionais e bebidas
 * precisam ser validados e substituídos pelo cardápio oficial do sistema Yunes (`[PREENCHER]`).
 */

export type PizzaCategory = 'TRADICIONAL' | 'ESPECIAL' | 'DOCE';

export interface PizzaFlavor {
  id: string;
  name: string;
  category: PizzaCategory;
  /** Preço para pizza grande inteira em BRL. `[PREENCHER]` confirmar no Yunes */
  priceLargeBrl: number;
  description: string;
  /** Sinônimos e termos comuns que clientes digitam no WhatsApp */
  aliases: string[];
  available: boolean;
  /** Indica explicitamente que o valor aguarda validação do cliente */
  placeholderTag: '[PREENCHER]';
}

export interface StuffedCrustOption {
  id: string;
  name: string;
  priceBrl: number;
  aliases: string[];
  available: boolean;
  placeholderTag: '[PREENCHER]';
}

export interface PizzaAddonOption {
  id: string;
  name: string;
  priceBrl: number;
  aliases: string[];
  available: boolean;
  placeholderTag: '[PREENCHER]';
}

export interface BeverageOption {
  id: string;
  name: string;
  volumeLabel: string;
  priceBrl: number;
  aliases: string[];
  available: boolean;
  placeholderTag: '[PREENCHER]';
}

export interface CatalogConfig {
  pizzaSizeLabel: string;
  pizzaSlicesLabel: string;
  /** Regra para pizza meio-a-meio: maior valor entre os 2 sabores ou média (`[PREENCHER]`) */
  halfAndHalfPricingRule: 'HIGHEST_FLAVOR' | 'AVERAGE_FLAVOR';
  flavors: PizzaFlavor[];
  crusts: StuffedCrustOption[];
  addons: PizzaAddonOption[];
  beverages: BeverageOption[];
}

export function createMockCatalog(): CatalogConfig {
  return {
    pizzaSizeLabel: 'Grande', // [PREENCHER: confirmar nomenclatura exata no Yunes]
    pizzaSlicesLabel: '8 fatias', // [PREENCHER: confirmar quantidade real de fatias]
    halfAndHalfPricingRule: 'HIGHEST_FLAVOR', // [PREENCHER: confirmar regra real da casa]
    flavors: [
      {
        id: 'pizza_mussarela',
        name: 'Mussarela',
        category: 'TRADICIONAL',
        priceLargeBrl: 68.0, // [PREENCHER]
        description: 'Molho de tomate artesanal, mussarela selecionada e orégano ([PREENCHER: descrição real])',
        aliases: ['mussarela', 'mucarela', 'queijo', 'mussarela tradicional'],
        available: true,
        placeholderTag: '[PREENCHER]',
      },
      {
        id: 'pizza_calabresa',
        name: 'Calabresa',
        category: 'TRADICIONAL',
        priceLargeBrl: 70.0, // [PREENCHER]
        description: 'Molho de tomate, mussarela, calabresa fatiada e cebola ([PREENCHER: descrição real])',
        aliases: ['calabresa', 'calabreza', 'calabresa acebolada'],
        available: true,
        placeholderTag: '[PREENCHER]',
      },
      {
        id: 'pizza_marguerita',
        name: 'Marguerita',
        category: 'TRADICIONAL',
        priceLargeBrl: 70.0, // [PREENCHER]
        description: 'Mussarela, tomate em rodelas, manjericão fresco e parmesão ([PREENCHER: descrição real])',
        aliases: ['marguerita', 'margherita', 'margerita'],
        available: true,
        placeholderTag: '[PREENCHER]',
      },
      {
        id: 'pizza_portuguesa',
        name: 'Portuguesa',
        category: 'TRADICIONAL',
        priceLargeBrl: 74.0, // [PREENCHER]
        description: 'Presunto, mussarela, ovo, cebola, pimentão e azeitonas ([PREENCHER: descrição real])',
        aliases: ['portuguesa', 'portuga'],
        available: true,
        placeholderTag: '[PREENCHER]',
      },
      {
        id: 'pizza_frango_catupiry',
        name: 'Frango com Catupiry',
        category: 'TRADICIONAL',
        priceLargeBrl: 76.0, // [PREENCHER]
        description: 'Frango desfiado temperado com cobertura de Catupiry ([PREENCHER: descrição real])',
        aliases: ['frango com catupiry', 'frango catupiry', 'frango e catupiry', 'frango'],
        available: true,
        placeholderTag: '[PREENCHER]',
      },
      {
        id: 'pizza_bacon_milho',
        name: 'Bacon com Milho',
        category: 'TRADICIONAL',
        priceLargeBrl: 76.0, // [PREENCHER]
        description: 'Mussarela, bacon crocante e milho verde ([PREENCHER: descrição real])',
        aliases: ['bacon com milho', 'bacon e milho', 'bacon'],
        available: true,
        placeholderTag: '[PREENCHER]',
      },
      {
        id: 'pizza_quatro_queijos',
        name: 'Quatro Queijos',
        category: 'ESPECIAL',
        priceLargeBrl: 80.0, // [PREENCHER]
        description: 'Mussarela, provolone, parmesão e catupiry ([PREENCHER: descrição real])',
        aliases: ['quatro queijos', '4 queijos'],
        available: true,
        placeholderTag: '[PREENCHER]',
      },
      {
        id: 'pizza_pepperoni',
        name: 'Pepperoni',
        category: 'ESPECIAL',
        priceLargeBrl: 82.0, // [PREENCHER]
        description: 'Mussarela especial e fatias de pepperoni ([PREENCHER: descrição real])',
        aliases: ['pepperoni', 'peperoni'],
        available: true,
        placeholderTag: '[PREENCHER]',
      },
      {
        id: 'pizza_minas_tche',
        name: 'Moda Minas Tchê',
        category: 'ESPECIAL',
        priceLargeBrl: 84.0, // [PREENCHER]
        description: 'Especial da casa unindo toque mineiro e gaúcho ([PREENCHER: receita real da casa])',
        aliases: ['moda minas tche', 'minas tche', 'moda da casa'],
        available: true,
        placeholderTag: '[PREENCHER]',
      },
      {
        id: 'pizza_costela',
        name: 'Costela Desfiada',
        category: 'ESPECIAL',
        priceLargeBrl: 88.0, // [PREENCHER]
        description: 'Costela bovina assada e desfiada com mussarela ([PREENCHER: descrição real])',
        aliases: ['costela', 'costela desfiada', 'gaucha', 'costela gaucha'],
        available: true,
        placeholderTag: '[PREENCHER]',
      },
      {
        id: 'pizza_picanha',
        name: 'Picanha na Brasa',
        category: 'ESPECIAL',
        priceLargeBrl: 92.0, // [PREENCHER]
        description: 'Tiras de picanha, mussarela e alho dourado ([PREENCHER: descrição real])',
        aliases: ['picanha', 'picanha na brasa'],
        available: true,
        placeholderTag: '[PREENCHER]',
      },
      {
        id: 'pizza_chocolate_morango',
        name: 'Chocolate com Morango',
        category: 'DOCE',
        priceLargeBrl: 74.0, // [PREENCHER]
        description: 'Creme de chocolate ao leite com morangos frescos ([PREENCHER: descrição real])',
        aliases: ['chocolate com morango', 'chocolate morango', 'chocolate'],
        available: true,
        placeholderTag: '[PREENCHER]',
      },
      {
        id: 'pizza_romeu_julieta',
        name: 'Romeu e Julieta',
        category: 'DOCE',
        priceLargeBrl: 72.0, // [PREENCHER]
        description: 'Mussarela cremosa com goiabada derretida ([PREENCHER: descrição real])',
        aliases: ['romeu e julieta', 'goiabada com queijo'],
        available: true,
        placeholderTag: '[PREENCHER]',
      },
    ],
    crusts: [
      {
        id: 'crust_catupiry',
        name: 'Borda de Catupiry',
        priceBrl: 14.0, // [PREENCHER]
        aliases: ['borda de catupiry', 'borda catupiry', 'catupiry na borda'],
        available: true,
        placeholderTag: '[PREENCHER]',
      },
      {
        id: 'crust_cheddar',
        name: 'Borda de Cheddar',
        priceBrl: 14.0, // [PREENCHER]
        aliases: ['borda de cheddar', 'borda cheddar', 'cheddar na borda'],
        available: true,
        placeholderTag: '[PREENCHER]',
      },
      {
        id: 'crust_cream_cheese',
        name: 'Borda de Cream Cheese',
        priceBrl: 16.0, // [PREENCHER]
        aliases: ['borda de cream cheese', 'borda cream cheese'],
        available: true,
        placeholderTag: '[PREENCHER]',
      },
      {
        id: 'crust_chocolate',
        name: 'Borda de Chocolate',
        priceBrl: 15.0, // [PREENCHER]
        aliases: ['borda de chocolate', 'borda chocolate'],
        available: true,
        placeholderTag: '[PREENCHER]',
      },
    ],
    addons: [
      {
        id: 'addon_bacon',
        name: 'Bacon Extra',
        priceBrl: 10.0, // [PREENCHER]
        aliases: ['bacon extra', 'adicional de bacon', 'adicional bacon', 'com extra de bacon'],
        available: true,
        placeholderTag: '[PREENCHER]',
      },
      {
        id: 'addon_catupiry',
        name: 'Catupiry Extra',
        priceBrl: 10.0, // [PREENCHER]
        aliases: ['catupiry extra', 'adicional de catupiry', 'adicional catupiry'],
        available: true,
        placeholderTag: '[PREENCHER]',
      },
      {
        id: 'addon_cheddar',
        name: 'Cheddar Extra',
        priceBrl: 10.0, // [PREENCHER]
        aliases: ['cheddar extra', 'adicional de cheddar', 'adicional cheddar'],
        available: true,
        placeholderTag: '[PREENCHER]',
      },
      {
        id: 'addon_mussarela',
        name: 'Mussarela Extra',
        priceBrl: 12.0, // [PREENCHER]
        aliases: ['mussarela extra', 'queijo extra', 'adicional de mussarela', 'adicional de queijo'],
        available: true,
        placeholderTag: '[PREENCHER]',
      },
    ],
    beverages: [
      {
        id: 'bev_coca_2l',
        name: 'Coca-Cola 2L',
        volumeLabel: '2 Litros',
        priceBrl: 15.0, // [PREENCHER]
        aliases: ['coca 2l', 'coca cola 2l', 'coca-cola 2l', 'coca 2 litros', 'coca cola 2 litros'],
        available: true,
        placeholderTag: '[PREENCHER]',
      },
      {
        id: 'bev_coca_zero_2l',
        name: 'Coca-Cola Zero 2L',
        volumeLabel: '2 Litros',
        priceBrl: 15.0, // [PREENCHER]
        aliases: ['coca zero 2l', 'coca cola zero 2l', 'coca-cola zero 2l', 'coca zero 2 litros'],
        available: true,
        placeholderTag: '[PREENCHER]',
      },
      {
        id: 'bev_guarana_2l',
        name: 'Guaraná Antarctica 2L',
        volumeLabel: '2 Litros',
        priceBrl: 13.0, // [PREENCHER]
        aliases: ['guarana 2l', 'guarana antarctica 2l', 'guarana 2 litros'],
        available: true,
        placeholderTag: '[PREENCHER]',
      },
      {
        id: 'bev_coca_lata',
        name: 'Coca-Cola Lata 350ml',
        volumeLabel: '350ml',
        priceBrl: 7.0, // [PREENCHER]
        aliases: ['coca lata', 'coca cola lata', 'coca-cola lata', 'coca 350ml'],
        available: true,
        placeholderTag: '[PREENCHER]',
      },
      {
        id: 'bev_guarana_lata',
        name: 'Guaraná Lata 350ml',
        volumeLabel: '350ml',
        priceBrl: 6.5, // [PREENCHER]
        aliases: ['guarana lata', 'guarana 350ml'],
        available: true,
        placeholderTag: '[PREENCHER]',
      },
      {
        id: 'bev_agua_500ml',
        name: 'Água Mineral 500ml',
        volumeLabel: '500ml',
        priceBrl: 5.0, // [PREENCHER]
        aliases: ['agua', 'agua mineral', 'agua 500ml', 'agua sem gas'],
        available: true,
        placeholderTag: '[PREENCHER]',
      },
    ],
  };
}

export function calculateHalfAndHalfPrice(
  flavorA: PizzaFlavor,
  flavorB: PizzaFlavor,
  rule: CatalogConfig['halfAndHalfPricingRule'],
): number {
  if (rule === 'AVERAGE_FLAVOR') {
    return Number(((flavorA.priceLargeBrl + flavorB.priceLargeBrl) / 2).toFixed(2));
  }
  return Math.max(flavorA.priceLargeBrl, flavorB.priceLargeBrl);
}
