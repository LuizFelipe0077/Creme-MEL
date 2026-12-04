import {
  slugify,
  type Category,
  type CategoryId,
  type OptionGroup,
  type Product,
  type Variant,
} from '../domain/types'

export const categories: Category[] = [
  { id: 'expresso', name: 'Açaí Expresso' },
  { id: 'confeitados', name: 'Açaís Confeitados' },
  { id: 'tigelas', name: 'Açaí na Tigela' },
  { id: 'barcas', name: 'Barcas e Especiais de Açaí' },
  { id: 'sorvetes', name: 'Sorvetes e Sobremesas' },
  { id: 'copos', name: 'Copos Especiais' },
  { id: 'shakes', name: 'Milk-Shakes' },
  { id: 'especiais', name: 'Shakes Especiais' },
  { id: 'mix', name: 'Shake Mix' },
  { id: 'cafes', name: 'Cafés Gelados' },
  { id: 'cremes', name: 'Cremes e Iogurtes' },
]
const sources: Record<CategoryId, string> = {
  expresso: 'Página Açaí Expresso',
  confeitados: 'Página Açaí Expresso',
  barcas: 'Página Açaí Expresso',
  tigelas: 'Página Açaí na Tigela',
  sorvetes: 'Página Sorvetes e Milk Shakes',
  shakes: 'Página Sorvetes e Milk Shakes',
  especiais: 'Páginas Milk Shakes e Copos Especiais',
  copos: 'Página Copos Especiais',
  cafes: 'Página Copos Especiais',
  mix: 'Página Shake Mix',
  cremes: 'Páginas Shake Mix e Copos Especiais',
}
const sizes = (labels: string[], prices: number[]): Variant[] =>
  labels.map((label, i) => ({ label, cents: prices[i] }))
const ml = (sizesMl: number[], cents: number[]) =>
  sizes(
    sizesMl.map((n) => n + ' ml'),
    cents,
  )
const unit = (cents: number) => sizes(['Unidade'], [cents])
function group(
  id: OptionGroup['id'],
  label: string,
  names: string[],
  min: number,
  max: number,
  cents = 0,
): OptionGroup {
  return { id, label, min, max, options: names.map((name) => ({ name, cents })) }
}
const flavor = (names: string[]) => group('flavor', 'Sabor', names, 1, 1)
const extras = ['Granola', 'Leite Ninho', 'Mel', 'Amendoim', 'Leite condensado']
const supplements = (names: string[]) => group('extras', 'Adicionais', names, 0, names.length, 300)
const cupExtras = supplements(extras)
const bowlExtras = supplements(['Paçoca', ...extras])
let order = 0
function item(
  category: CategoryId,
  name: string,
  variants: Variant[],
  fields: Partial<Product> = {},
): Product {
  const id = slugify(name)
  return {
    id,
    slug: id,
    name,
    category,
    variants,
    description: '',
    ingredients: [],
    groups: [],
    minQuantity: 1,
    maxQuantity: 99,
    available: true,
    source: sources[category],
    order: ++order,
    ...fields,
  }
}
const confeitados: [string, string[], boolean?][] = [
  ['Leite Ninho e Leite Condensado', ['Leite Ninho', 'leite condensado']],
  ['Nutella e Chocoball', ['Nutella', 'Chocoball', 'leite condensado'], true],
  ['Paçoca e Amendoim', ['paçoca', 'amendoim', 'leite condensado']],
  ['Ninho e Ovomaltine', ['Leite Ninho', 'leite condensado', 'Ovomaltine']],
  ['Ninho e Banana', ['Leite Ninho', 'banana', 'leite condensado']],
  ['Confete', ['confete', 'leite condensado'], true],
  ['Morango e Creme de Ninho', ['morango', 'creme de Ninho']],
  ['Farinha Láctea', ['leite condensado', 'farinha láctea']],
]
const bowls: [string, string[], number[], string?][] = [
  ['Tropical', ['banana', 'granola', 'leite condensado'], [2000, 2200]],
  ['Mix', ['banana', 'morango', 'granola', 'Leite Ninho', 'leite condensado'], [2200, 2500]],
  [
    'Milk',
    ['banana', 'morango', 'granola', 'Nutella', 'creme de Leite Ninho', 'leite condensado'],
    [2500, 2800],
  ],
  [
    'Zero Açúcar',
    ['banana', 'kiwi', 'morango', 'granola', 'mel'],
    [2300, 2500],
    'Confirmar o alcance do nome comercial. A receita impressa inclui mel.',
  ],
  [
    'Premium',
    ['banana', 'morango', 'Leite Ninho', 'calda de morango', 'granola', 'castanha', 'leite condensado'],
    [2500, 2800],
  ],
  [
    'Especial',
    ['banana', 'morango', 'Leite Ninho', 'Nutella', 'castanha', 'granola', 'leite condensado'],
    [2800, 3100],
  ],
]
const iceCreams: [string, number][] = [
  ['Casquinha tradicional', 700],
  ['Cascão tradicional', 1000],
  ['Casquinha recheada', 1100],
  ['Cascão especial', 1500],
  ['Cascão com Nutella', 1500],
  ['Sundae', 1300],
  ['Top Sundae', 1600],
  ['Taça Especial', 1600],
  ['Mini Bis', 1500],
  ['Petit Gâteau', 2690],
]
const chocolates = [
  'Diamante Negro com Lacta',
  'Sonho de Valsa',
  'Prestígio',
  'Ouro Branco com Ovomaltine',
  'KitKat com Ovomaltine',
  'Bis com Ovomaltine',
]
const editorial: Record<string, number> = {
  'KitKat com Ovomaltine': 1,
  'Ouro Branco com Ovomaltine': 2,
  'Sonho de Valsa': 3,
}
const regular = [
  'Abacaxi',
  'Banana',
  'Brigadeiro',
  'Chocolate',
  'Chocomenta',
  'Creme',
  'Flocos',
  'Leite Ninho',
  'Ovomaltine',
  'Nutella',
  'Limão',
  'Maracujá',
  'Menta',
  'Morango',
  'Negresco',
  'Leite condensado',
  'Paçoca',
  'Prestígio',
  'Vinho com abacaxi',
  'Vinho com leite condensado',
  'Vinho com maracujá',
  'Vinho com morango',
]
const special = [
  'Ovomaltine com Ninho',
  'Cookies',
  'Chocolate com Ovomaltine',
  'Iogurte com Morango',
  'Leite Ninho com Nutella',
  'Oreo',
  'Morango com Nutella',
  'Açaí',
  'Ovomaltine com Nutella',
  'Ovomaltine com Morango',
  'Morango com Leite Ninho',
  'Leite Ninho Trufado',
]
const mix = [
  'Cookie Trufado',
  'Sonho de Valsa Trufado',
  'Ovomaltine com Nutella',
  'Maracujá Trufado',
  'Abacaxi com Coco',
  'Morango Trufado',
  'Banana com Farinha Láctea',
  'Doce de Leite com Negresco',
  'Ninho Trufado',
  'Cereja com Negresco Trufado',
]
export const catalog: Product[] = [
  item(
    'expresso',
    'Açaí Expresso — Copo tradicional',
    ml([120, 180, 240, 300, 400, 500], [900, 1000, 1200, 1600, 1800, 2000]),
    { groups: [cupExtras] },
  ),
  item('expresso', 'Açaí Expresso — Casquinha', unit(900)),
  item('expresso', 'Açaí Expresso — Cascão', unit(1300)),
  ...confeitados.map(([name, ingredients, premium]) =>
    item(
      'confeitados',
      'Açaí com ' + name,
      ml([300, 400, 500], premium ? [2000, 2400, 2700] : [1900, 2300, 2600]),
      { ingredients: ['Açaí', ...ingredients], groups: [cupExtras] },
    ),
  ),
  ...bowls.map(([name, ingredients, cents, validation]) =>
    item('tigelas', 'Açaí ' + name, ml([400, 500], cents), {
      ingredients: ['Açaí', ...ingredients],
      groups: [bowlExtras],
      validation,
    }),
  ),
  item('barcas', 'Energético Tribomba', ml([300, 400, 500], [1600, 1900, 2200]), {
    ingredients: [
      'Açaí',
      'castanha',
      'amendoim',
      'granola',
      'paçoca',
      'rapadura',
      'xarope de guaraná',
      'leite condensado',
      'Leite Ninho',
      'mel',
    ],
    groups: [cupExtras],
  }),
  item('barcas', 'Barca de Açaí', sizes(['600 ml', '1 kg', '1,5 kg'], [4000, 6000, 7500]), {
    ingredients: [
      'Açaí',
      'banana',
      'morango',
      'kiwi',
      'Leite Ninho',
      'leite condensado',
      'granola',
      'castanha',
      'confete',
      'Mini Bis',
    ],
    groups: [cupExtras],
  }),
  ...iceCreams.map(([name, price]) => item('sorvetes', name, unit(price))),
  ...chocolates.map((name) => item('copos', name, ml([300], [1800]), { featured: editorial[name] })),
  item('shakes', 'Milk-Shake Tradicional', ml([300, 400, 500, 700], [1600, 1900, 2100, 2800]), {
    groups: [flavor(regular)],
    validation: 'Confirmar composição dos sabores com vinho.',
  }),
  item('especiais', 'Milk-Shake Especial', ml([300, 400, 500, 700], [1800, 2100, 2300, 3100]), {
    groups: [flavor(special)],
  }),
  ...[
    'Milk-Shake Nutella com Ovomaltine',
    'Milk-Shake Nutella com Castanha',
    'Milk-Shake com Taça Confeitada',
  ].map((name) =>
    item('especiais', name, ml([300, 500], [2200, 2700]), {
      section: 'Milk-Shakes em Taça',
      validation: 'Confirmar sabores elegíveis para as taças.',
    }),
  ),
  item('mix', 'Shake Mix', ml([300], [1800]), {
    description: 'Um shake para tomar de colher.',
    groups: [flavor(mix)],
  }),
  item('cafes', 'Cappuccino Gelado — Ice Coffee', ml([300, 500], [1800, 2300]), {
    groups: [flavor(['Cappuccino', 'Chococcino', 'Extra Forte'])],
    featured: 4,
  }),
  item('cremes', 'Creme de Açaí', ml([500], [2000]), {
    description: 'Batido com: Morango ou Cupuaçu e Paçoca.',
    validation: 'Confirmar a combinação dos ingredientes antes de ativar seletores.',
  }),
  item('cremes', 'Iogurte Natural', ml([300, 400, 500], [1800, 2100, 2300]), {
    groups: [
      group(
        'sides',
        'Acompanhamentos',
        [
          'Morango',
          'Kiwi',
          'Banana',
          'Manga',
          'Geleia de morango',
          'Geleia de maracujá',
          'Geleia de frutas vermelhas',
        ],
        0,
        4,
      ),
    ],
  }),
]
