// Who is on the stage. Everybody has an address of their own there, <host>.lens.localhost: a browser keeps their sign-in apart by it,
// and the lens knows by it who clicks.
import type { ContextIR, ModelIR } from '../../../Tarol-Language/packages/language/src/ir.js';
export interface OnStage { name: string; roles: string[]; /** Their part of the address. */ host: string }
/** Every *.localhost is this machine, and one name above all of them makes the lens' page and theirs one site: a product's cookies work. */
export const domain = 'lens.localhost';
/** What this language version may not know yet: the people a model names for its tests (Tarol-Language D-81). */
export type WithPeople = ContextIR & { people?: { name: string; claims: string[] }[] };

export function onStage(people: Iterable<readonly [name: string, roles: string[]]>): OnStage[] {
    const taken = new Set<string>();
    return [...people].map(([name, roles]) => {
        const plain = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'somebody'; let host = plain; for (let i = 2; taken.has(host); i++) host = `${plain}-${i}`;
        taken.add(host); return { name, roles, host };
    });
}
/** Whom to put on the stage of a product that names nobody itself: the people of its model, otherwise one for each role. */
export function peopleOf(model: ModelIR): [name: string, roles: string[]][] {
    const named = new Map<string, string[]>(); for (const c of model.contexts as WithPeople[]) for (const p of c.people ?? []) named.set(p.name, [...new Set([...named.get(p.name) ?? [], ...p.claims])]);
    if (named.size) return [...named];
    return [...new Map(model.contexts.flatMap(c => c.roles.map(r => [r.claim, r.name[0]!.toLowerCase() + r.name.slice(1)] as const)))].map(([claim, name]) => [name, [claim]]);
}
/** Whose address this is: ada.lens.localhost:4801 → ada. */
export const hostOf = (host: string | undefined) => new RegExp(`^([a-z0-9-]+)\\.${domain.replaceAll('.', '\\.')}(:\\d+)?$`).exec(host ?? '')?.[1];
