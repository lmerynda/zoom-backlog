#!/usr/bin/env node
// One-time migration for a data folder written before products had slots: gives every product its place on the
// portfolio, in the order products.json lists them (the order the portfolio drew them in), after keeping a copy of the
// file. Running it again changes nothing. Usage: node scripts/migrate-slots.mjs <data folder>
import { copyFile, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const dir = process.argv[2]
if (!dir) { console.error('usage: node scripts/migrate-slots.mjs <data folder>'); process.exit(2) }
const file = join(dir, 'products.json')
const products = JSON.parse(await readFile(file, 'utf8'))
if (products.every(p => Number.isInteger(p.slot))) { console.log('every product already has a slot: nothing to do'); process.exit(0) }
if (products.some(p => Number.isInteger(p.slot))) { console.error('some products have slots and some do not: fix products.json by hand'); process.exit(1) }
const backup = `${file}.before-slots`
await copyFile(file, backup)
await writeFile(file, JSON.stringify(products.map((p, slot) => ({ ...p, slot })), null, 2) + '\n')
console.log(`gave ${products.length} products slots 0..${products.length - 1}; the old file is ${backup}`)
