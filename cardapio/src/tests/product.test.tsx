import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import ProductSheet from '../features/product/ProductSheet'
import { catalog } from '../data/catalog'
afterEach(cleanup)

it('abre a personalização, exige tamanho e sabor e comunica o valor correto', async () => {
  const product = catalog.find((p) => p.name === 'Milk-Shake Tradicional')!
  const save = vi.fn(() => true)
  render(<ProductSheet product={product} onSave={save} onClose={() => {}} />)
  expect(screen.getByRole('dialog', { name: product.name })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /Adicionar ao carrinho/ }))
  await screen.findByText('Escolha um tamanho.')
  await screen.findByText('Escolha um sabor.')
  expect(save).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('radio', { name: /500 ml/ }))
  fireEvent.click(screen.getByRole('radio', { name: /^Morango$/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Aumentar quantidade' }))
  fireEvent.click(screen.getByRole('button', { name: /Adicionar ao carrinho.*42,00/ }))
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({ variant: '500 ml', quantity: 2, choices: { flavor: ['Morango'] } }),
    ),
  )
})

it('aciona o fechamento acessível', () => {
  const close = vi.fn()
  render(<ProductSheet product={catalog[0]} onSave={() => true} onClose={close} />)
  fireEvent.click(screen.getByRole('button', { name: /^Fechar$/ }))
  expect(close).toHaveBeenCalledOnce()
})
