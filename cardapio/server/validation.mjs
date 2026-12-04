const fieldLabels = {
  name: 'Nome', title: 'Título', description: 'Descrição', username: 'Usuário',
  password: 'Senha', role: 'Permissão', active: 'Status', status: 'Status',
  category: 'Categoria', image: 'Imagem principal', imageUrl: 'Imagem',
  mobileImage: 'Imagem para smartphone', productId: 'Produto de destino',
  imageFrame: 'Enquadramento da imagem', fit: 'Ajuste da imagem',
  x: 'Posição horizontal', y: 'Posição vertical', zoom: 'Zoom da imagem',
  variants: 'Tamanhos e preços', groups: 'Grupos de opções', options: 'Opções',
  ingredients: 'Ingredientes', gallery: 'Galeria de fotos', imageAlt: 'Texto alternativo',
  label: 'Nome exibido', cents: 'Preço em centavos', min: 'Mínimo', max: 'Máximo',
  order: 'Ordem no cardápio', available: 'Disponibilidade', featured: 'Destaque',
  minQuantity: 'Quantidade mínima', maxQuantity: 'Quantidade máxima',
  maxLines: 'Limite de itens por pedido', maxNote: 'Limite da observação',
  ordersPerMinute: 'Limite de pedidos por minuto', guestHistoryHours: 'Duração do histórico',
  number: 'Número da mesa', start: 'Número inicial', count: 'Quantidade',
  note: 'Observação', reason: 'Motivo', cancellationReasonPublic: 'Motivo do cancelamento',
  defaultFulfillmentMode: 'Forma de entrega dos pedidos', publicUrl: 'Endereço público',
  about: 'Sobre a sorveteria', logoUrl: 'Logotipo da loja', receiving: 'Recebimento',
  message: 'Mensagem', hours: 'Horário exibido', open: 'Abertura', close: 'Fechamento',
  tracking: 'Acompanhamento de pedidos', alertSound: 'Som de alerta',
  qrTemplate: 'Modelo do QR Code', qrColor: 'Cor do QR Code', qrMessage: 'Texto da arte',
  qrSizeMm: 'Tamanho da arte (mm)', qrBleedMm: 'Margem de corte (mm)',
  estimatedMinutes: 'Tempo estimado', uploadMaxBytes: 'Tamanho máximo do arquivo (bytes)',
  mode: 'Modo de impressão', host: 'Endereço da impressora', port: 'Porta de conexão',
  queueName: 'Fila do Windows', paperWidth: 'Largura do papel', copies: 'Número de vias',
  pollSeconds: 'Intervalo de consulta', cut: 'Corte do papel',
}
const bannerLabels = {
  name: 'Nome interno da campanha', eyebrow: 'Chamada acima do título',
  button: 'Texto do botão', desktopTitle: 'Título no desktop',
  desktopDescription: 'Descrição no desktop', active: 'Banner ativo',
  frames: 'Enquadramento', desktop: 'Desktop', tablet: 'Tablet', mobile: 'Smartphone',
  layout: 'Composição', fit: 'Ajuste da imagem', positionX: 'Posição horizontal',
  positionY: 'Posição vertical', x: 'Posição horizontal', y: 'Posição vertical',
  zoom: 'Zoom da imagem', id: 'Identificação da campanha',
}

function fieldLabel(path) {
  if (path[0] === 'orderAutoFinalize')
    return path[1] === 'minutes' ? 'Prazo de finalização automática (minutos)' : 'Temporizador de finalização'
  if (path[0] === 'banners') {
    if (typeof path[1] !== 'number') return 'Lista de banners'
    const field = path.slice(2).map(key => bannerLabels[key] ?? fieldLabels[key]).filter(Boolean)
    return ['Banner ' + (path[1] + 1), ...field].join(' · ')
  }
  if (path[0] === 'ids') return 'Seleção dos destaques'
  return path.map(key => typeof key === 'number' ? 'Item ' + (key + 1) : fieldLabels[key]).filter(Boolean).join(' · ')
}

function reason(issue) {
  const { code, origin, path } = issue
  if (code === 'custom') return issue.message
  if (code === 'unrecognized_keys')
    return 'Foram recebidos dados incompatíveis com esta versão. Atualize o painel e o serviço da loja.'
  if (code === 'invalid_value' || code === 'invalid_format' || code === 'invalid_union')
    return 'Escolha uma opção válida ou confira o formato do valor.'
  if (code === 'invalid_type') {
    if (issue.expected === 'int') return 'Informe um número inteiro.'
    if (issue.expected === 'number') return 'Informe um número válido.'
    return 'Confira se os dados obrigatórios estão preenchidos corretamente.'
  }
  if (code === 'too_big' || code === 'too_small') {
    const maximum = code === 'too_big'
    const limit = maximum ? issue.maximum : issue.minimum
    const field = path.at(-1)
    if (path[0] === 'banners' && field === 'zoom') return 'Use um zoom de 50% a 250%.'
    if (path[0] === 'banners' && ['x', 'y'].includes(field)) return 'Use uma posição entre −50% e 50%.'
    if (origin === 'string') return 'Use ' + (maximum ? 'até ' : 'pelo menos ') + limit + ' caracteres.'
    if (origin === 'array') return 'Informe ' + (maximum ? 'até ' : 'pelo menos ') + limit + (limit === 1 ? ' item.' : ' itens.')
    return 'Informe um valor ' + (maximum ? 'de até ' : 'de pelo menos ') + limit + '.'
  }
  return 'Confira os dados preenchidos e tente novamente.'
}

export function validationResponse(issues) {
  const first = issues[0]
  const label = first && fieldLabel(first.path)
  return {
    error: first ? (label ? label + '. ' : '') + reason(first) : 'Confira os dados preenchidos e tente novamente.',
    code: 'VALIDATION',
    fields: issues.map(issue => issue.path.join('.')),
  }
}
