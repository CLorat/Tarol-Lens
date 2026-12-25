// The products the lens can show: products.json, and products.local.json for those that are nobody else's business (not committed).
import { existsSync, readFileSync } from 'node:fs';
export interface Product { repo: string; model: string; title: string; csharp: boolean; openapi?: string }
const read = (name: string): Record<string, Product> => { const f = new URL(`../${name}`, import.meta.url); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) as Record<string, Product> : {}; };
export const products = { ...read('products.json'), ...read('products.local.json') };
