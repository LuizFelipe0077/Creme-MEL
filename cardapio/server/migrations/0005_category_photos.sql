UPDATE categories
SET imageUrl = '/images/' || CASE id
  WHEN 'expresso' THEN 'atalho-acai.webp'
  WHEN 'confeitados' THEN 'acai-banana-sm.webp'
  WHEN 'tigelas' THEN 'atalho-acai.webp'
  WHEN 'barcas' THEN 'atalho-acai.webp'
  WHEN 'copos' THEN 'hero-cutout-sm.webp'
  WHEN 'shakes' THEN 'atalho-shakes.webp'
  WHEN 'cafes' THEN 'atalho-cafes.webp'
  WHEN 'especiais' THEN 'atalho-shakes.webp'
  WHEN 'mix' THEN 'atalho-shakes.webp'
  WHEN 'sorvetes' THEN 'atalho-sobremesas.webp'
  WHEN 'cremes' THEN 'hero-sm.webp'
END, updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE imageUrl = '' AND icon = '' AND id IN (
  'expresso', 'confeitados', 'tigelas', 'barcas', 'copos', 'shakes',
  'cafes', 'especiais', 'mix', 'sorvetes', 'cremes'
);

UPDATE revision SET value = value + 1 WHERE id = 1;
