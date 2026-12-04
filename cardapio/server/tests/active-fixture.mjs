// Existing business regression suites use private temporary databases and a stable active lease.
export async function activeFixture(db) {
  await db
    .prepare(
      `UPDATE operational_authority SET instance='fixture', holder='fixture',
    generation=1, expires=4102444800000, state='ACTIVE'`,
    )
    .run()
}
