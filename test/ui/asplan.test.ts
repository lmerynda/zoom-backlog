import { describe, expect, it } from 'vitest'
import { asPlan } from '../../src/ui/plan.ts'

// Plan's ctx is the app with Plan's own way to a card. What the app's methods write through it is the app's.
class App {
  readerCite = ''
  went: string[] = []
  planGo(id: string) { this.went.push(`plan ${id}`) }
  fly(id: string) { this.went.push(`fly ${id}`) }
  read(cite: string) { this.readerCite = cite }
  step(id: string) { this.fly(id) }
}

describe("Plan's ctx", () => {
  it('goes to a card the way Plan does, also from inside an app method', () => {
    const app = new App(), plan = asPlan(app)
    plan.fly('i:a')
    plan.step('i:b')
    expect(app.went).toEqual(['plan i:a', 'plan i:b'])
  })

  it("writes what the app's methods write onto the app, never onto itself", () => {
    const app = new App(), plan = asPlan(app)
    plan.read('#cite=atlas-warehouse-ops/s2/6-6')
    expect(app.readerCite).toBe('#cite=atlas-warehouse-ops/s2/6-6')
    expect(Object.keys(plan)).toEqual(Object.keys(app))
  })

  it('reads what the app holds now, changed after it was made', () => {
    const app = new App(), plan = asPlan(app)
    app.readerCite = '#cite=x/s1/1-1'
    expect(plan.readerCite).toBe('#cite=x/s1/1-1')
  })
})
