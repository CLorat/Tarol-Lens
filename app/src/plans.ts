// Plans and places (Tarol.Plans), as far as the lens needs them: a stored one read as words, what the model says each allows, and the
// check a generated command makes of both. How large a picture is stands in its file, which only the product reads.
import { hidden, setBy, storedInputs, type TextWrite } from './texts.js';
import { spaced } from './model.js';
import type { AggregateIR, CommandIR, ContextIR, EntityIR, ExprIR, FieldIR, PlaceThingIR, TypeIR } from '../../../Tarol-Language/packages/language/src/ir.js';

export interface Size { width: number; height: number }
export interface RawSheet { id: string; name: string; picture: { id: string; width?: number; height?: number; small?: string } }
/** A plan and a place as the product's JSON has them. */
export interface RawPlan { sheets: RawSheet[] }
export interface RawPlace { of: string; kind?: string; sheet: string; x: number; y: number }
type Members = Record<string, unknown>;
const isObject = (x: unknown): x is Members => typeof x === 'object' && x !== null && !Array.isArray(x), isBuiltin = (t: TypeIR | undefined, name: string) => t?.kind === 'builtin' && t.name === name;
const isSheet = (x: unknown): x is RawSheet => isObject(x) && typeof x['id'] === 'string' && typeof x['name'] === 'string' && isObject(x['picture']) && typeof x['picture']['id'] === 'string';
export const isPlan = (x: unknown): x is RawPlan => isObject(x) && !('$type' in x) && Array.isArray(x['sheets']) && x['sheets'].every(isSheet);
export const isPlace = (x: unknown): x is RawPlace => isObject(x) && !('$type' in x) && typeof x['of'] === 'string' && typeof x['sheet'] === 'string' && typeof x['x'] === 'number' && typeof x['y'] === 'number';
export const isPlanType = (t: TypeIR | undefined) => isBuiltin(t, 'PlanSheets'), isPlaceType = (t: TypeIR | undefined) => isBuiltin(t, 'PlaceOnPlan'), onPlans = (t: TypeIR | undefined) => isPlanType(t) || isPlaceType(t);

/** A place counts a sheet's width as this many steps, and its height in the same ones. */
export const across = 10_000;
const most = 50, longest = 80;
/** How far down a sheet goes: as far as its picture is high. One that nobody measured is a square. */
export const depthOf = (p: RawSheet['picture']) => p.width && p.height ? Math.ceil(across * p.height / p.width) : across;

// ---- their one JSON: two are equal when it is ----
const plain = (id: string) => /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(id) ? id.toLowerCase() : id;
/** What a newer version has beside the members: the check refuses it, so it may not get lost before. */
const beside = (x: object, known: string[]) => Object.keys(x).filter(k => !known.includes(k)).sort().map(k => [k, (x as Members)[k]] as const);
const planMembers = ['sheets'], sheetMembers = ['id', 'name', 'picture'], pictureMembers = ['id', 'width', 'height', 'small'], placeMembers = ['of', 'kind', 'sheet', 'x', 'y'];
export const planJson = (p: RawPlan) => JSON.stringify({ sheets: p.sheets.map(s => ({
    id: plain(s.id), name: s.name.trim(), picture: { id: plain(s.picture.id), ...(s.picture.width && s.picture.height ? { width: s.picture.width, height: s.picture.height } : {}), ...(s.picture.small ? { small: plain(s.picture.small) } : {}), ...Object.fromEntries(beside(s.picture, pictureMembers)) }, ...Object.fromEntries(beside(s, sheetMembers)),
})), ...Object.fromEntries(beside(p, planMembers)) });
export const placeJson = (p: RawPlace) => JSON.stringify({ of: plain(p.of), ...(p.kind ? { kind: p.kind } : {}), sheet: plain(p.sheet), x: p.x, y: p.y, ...Object.fromEntries(beside(p, placeMembers)) });

// ---- as words ----
export const planWords = (p: RawPlan) => !p.sheets.length ? 'no sheets' : `${p.sheets.length} sheet${p.sheets.length > 1 ? 's' : ''}: ${p.sheets.map(s => s.name.trim() || '(no name)').join(', ')}`;
/** Where something is, as somebody would say it. Only with its sheet is there a name, and a height to say how far down it is. */
export const placeWords = (p: RawPlace, sheet?: RawSheet) => sheet ? `on “${sheet.name.trim()}”, ${Math.round(p.x * 100 / across)} % from the left, ${Math.round(p.y * 100 / depthOf(sheet.picture))} % from the top` : `on sheet …${p.sheet.slice(-6)}, at ${p.x} | ${p.y}`;
/** The sheets that were seen, by their id: a place names its sheet by nothing else. */
export class Sheets {
    private readonly all = new Map<string, RawSheet>();
    /** Looks for plans in a value of any shape, the newest last. */
    see(x: unknown, deep = 0): void { if (isPlan(x)) for (const s of x.sheets) this.all.set(plain(s.id), s); else if (deep < 6 && typeof x === 'object' && x !== null) for (const y of Object.values(x)) this.see(y, deep + 1); }
    of(p: RawPlace) { return this.all.get(plain(p.sheet)); }
    words(p: RawPlace) { return placeWords(p, this.of(p)); }
}

/** What a form offers to place something on: a thing, and the sheets it has now. */
export interface Offer { label: string; of: string; kind?: string; sheets: RawSheet[] }

// ---- as values of the model ----
export class Plan {
    readonly raw: RawPlan; readonly json: string;
    constructor(raw: RawPlan) { this.json = planJson(raw); this.raw = JSON.parse(this.json) as RawPlan; }
    toString() { return planWords(this.raw); }
}
export class Place {
    readonly json: string;
    constructor(readonly raw: RawPlace) { this.json = placeJson(raw); }
    toString() { return placeWords(this.raw); }
}

/** A picture the lens makes up for a new sheet, where nothing reads a file: blank, and this large. */
export const blank: Size = { width: 1200, height: 900 };
/** The names somebody typed, a line for each sheet. A sheet keeps its name, or its place among as many: what stands on it stays. */
export function namedSheets(s: string, was: RawPlan | undefined, id: () => string = () => crypto.randomUUID()): { plan: RawPlan; made: string[] } {
    const names = s.split(/\r?\n/).map(l => l.trim()).filter(Boolean), left = [...was?.sheets ?? []], made: string[] = [], take = (i: number) => i < 0 ? undefined : left.splice(i, 1)[0];
    const kept = names.map(n => take(left.findIndex(x => x.name === n))), renamed = names.length === was?.sheets.length;
    return { plan: { sheets: names.map((name, i) => { const old = kept[i] ?? (renamed ? take(left.findIndex(x => x.id === was.sheets[i]!.id)) : undefined); if (old) return { ...old, name }; const picture = id(); made.push(picture); return { id: id(), name, picture: { id: picture } }; }) }, made };
}

// ---- what the model says of them ----
export const planWrites = (a: AggregateIR, x: CommandIR): TextWrite[] => storedInputs(a, x, onPlans);
/** How many sheets a field takes. */
export const mostOf = (f: FieldIR) => Math.min(f.plan?.max ?? most, most);
/** Whose sheets one of a place's things shows: `the plan of the station of its area`, `the drawings of its model, as a place on this one`. */
export function thingWords(t: PlaceThingIR): string {
    const of = (path: string[]) => [...path].reverse().map((s, i) => i === path.length - 1 ? `its ${spaced(s)}` : `the ${spaced(s)}`).join(' of ');
    return `${t.path.length + t.sheets.path.length ? 'the' : 'its own'} ${spaced(t.sheets.field)}${t.path.length + t.sheets.path.length ? ` of ${of([...t.path, ...t.sheets.path])}` : ''}${t.sheets.path.length ? `, as a place on ${t.path.length ? of(t.path) : 'this one'}` : ''}`;
}
/** What a stored plan or place allows, in a sentence without its end. */
export function allowsOn(f: FieldIR): string {
    if (isPlanType(f.type)) return `is a plan of at most ${mostOf(f)} sheet${mostOf(f) > 1 ? 's' : ''}, each a name and a picture`;
    return f.place === 'code' ? 'is a place on a plan, and whose plan is decided in C#' : `is a place on a sheet of ${(f.place ?? []).map(thingWords).join(', or of ') || 'a plan'}`;
}
/** An entity that is there already and that a command's events are on: what its expressions call it, and the path with its id (the language's existingEntities). */
export interface Existing { name: string; entity: EntityIR; at: ExprIR }
export function existing(a: AggregateIR, x: CommandIR): Existing[] {
    const found = new Map<string, Existing>();
    for (const e of x.emits) {
        const entity = e.at && a.entities.find(y => y.name === e.entity); if (!entity || entity.events.find(y => y.name === e.event)?.role === 'creates') continue;
        const key = `${entity.name} ${JSON.stringify(e.at)}`; if (!found.has(key)) found.set(key, { name: entity.name[0]!.toLowerCase() + entity.name.slice(1), entity, at: e.at! });
    }
    return [...found.values()];
}
/** The inputs of a command that name an entity which is there: a row of it. */
export const rowInputs = (a: AggregateIR, x: CommandIR) => new Map(existing(a, x).flatMap(y => y.at.kind === 'path' && y.at.head === 'input' && y.at.segments.length === 1 ? [[y.at.segments[0]!, y.entity] as const] : []));
/** The commands that give a stored place, and those that take it away: an event that stores nothing there. */
export function placedBy(c: ContextIR, a: AggregateIR, f: FieldIR, entity?: EntityIR): { put: CommandIR[]; off: CommandIR[] } {
    const own = c.commands.filter(x => x.aggregate === a.name);
    return {
        put: own.filter(x => planWrites(a, x).some(w => w.field === f && w.entity === entity?.name)),
        off: own.filter(x => x.emits.some(e => {
            const event = (e.entity ?? '') === (entity?.name ?? '') ? (entity ?? a).events.find(y => y.name === e.event) : undefined;
            return !!event && e.mappings.some(m => m.value.kind === 'literal' && m.value.literal.kind === 'null' && setBy((entity ?? a).fields, event, m.field, onPlans).includes(f));
        })),
    };
}

// ---- the check a generated command makes ----
/** The code it is refused with and the sheet that is about, or what only the product can say. Neither: it may be saved. */
export interface Checked { refused?: string; at?: RawSheet; unknown?: string }
const same = (a: Size, b: Size) => { const [x, y] = [a.width * b.height, a.height * b.width]; return Math.abs(x - y) * 200 <= Math.max(x, y); };
const sizeOf = (p?: RawSheet['picture']): Size | undefined => p?.width && p.height ? { width: p.width, height: p.height } : undefined;
/**
 * A plan against its field and the plan that is there, with the size each picture has (PlanCheck). `pictures`: the size of those that were
 * uploaded, where somebody here knows it; what isn't known is said, never guessed.
 */
export function checkPlan(f: FieldIR, plan: Plan, stored: Plan | undefined, pictures: ReadonlyMap<string, Size>): { plan: Plan; found: Checked } {
    const old = new Map((stored?.raw.sheets ?? []).map(s => [s.id, s])), measured = new Map((stored?.raw.sheets ?? []).flatMap(s => { const z = sizeOf(s.picture); return z ? [[s.picture.id, z] as const] : []; }));
    const small = new Set((stored?.raw.sheets ?? []).filter(s => sizeOf(s.picture) && s.picture.small).map(s => `${s.picture.id} ${s.picture.small}`)), { sheets } = plan.raw;
    const more = beside(plan.raw, planMembers).length || sheets.some(s => beside(s, sheetMembers).length || beside(s.picture, pictureMembers).length);
    if (more) return { plan, found: { refused: 'Plan.UnknownMember' } };
    if (sheets.length > Math.max(mostOf(f), old.size)) return { plan, found: { refused: 'Plan.TooManySheets' } };
    // what a request says of a size counts for nothing: it stands in the plan that is there, or in the file
    const size = (s: RawSheet) => measured.get(s.picture.id) ?? pictures.get(s.picture.id);
    const sized = new Plan({ sheets: sheets.map(s => { const { width: _w, height: _h, ...picture } = s.picture; return { ...s, picture: { ...picture, ...size(s) } }; }) });
    const stays = (s: RawSheet) => old.get(s.id)?.name === s.name, names = new Set(sheets.filter(stays).map(s => s.name.toLowerCase())), ids = new Set<string>();
    const look = (s: RawSheet): Checked => {
        if (ids.has(s.id)) return { refused: 'Plan.SheetTwice' }; ids.add(s.id);
        if (!stays(s)) {
            if (!s.name) return { refused: 'Plan.NameEmpty' }; if (s.name.length > longest) return { refused: 'Plan.NameTooLong' }; if (hidden(s.name, false)) return { refused: 'Plan.Character' };
            if (names.has(s.name.toLowerCase())) return { refused: 'Plan.NameTwice' }; names.add(s.name.toLowerCase());
        }
        const is = size(s), was = sizeOf(old.get(s.id)?.picture); if (!is) return { unknown: `whether the picture of “${s.name}” is there, and how large it is, only the product knows: it reads the file` };
        if (was && old.get(s.id)!.picture.id !== s.picture.id && !same(is, was)) return { refused: 'Plan.Proportions' };
        return s.picture.small && !small.has(`${s.picture.id} ${s.picture.small}`) ? { unknown: `whether the small picture of “${s.name}” shows the same only the product knows: it reads the file` } : {};
    };
    // the product looks at every sheet and says all it finds: what is wrong for certain counts before what nobody here knows
    const all = sheets.map(s => ({ ...look(s), at: s })); return { plan: sized, found: all.find(x => x.refused) ?? all.find(x => x.unknown) ?? {} };
}
/** One of the things a place may be on, as it is now: its id, its sheets, and what a place calls its kind. */
export interface PlanOf { of: string; plan?: Plan; kind?: string }
/** A place against the plans of its things (PlaceCheck). One that stays may stay: a place outlives its sheet. */
export function checkPlace(place: Place, stored: Place | undefined, plans: PlanOf[]): Checked {
    const p = place.raw; if (beside(p, placeMembers).length) return { refused: 'Place.UnknownMember' }; if (place.json === stored?.json) return {};
    for (const on of plans) {
        if (plain(on.of) !== plain(p.of) || !on.plan || (on.kind ?? '') !== (p.kind ?? '')) continue;
        const sheet = on.plan.raw.sheets.find(s => s.id === plain(p.sheet)); if (!sheet) return { refused: 'Place.SheetGone' };
        return p.x >= 0 && p.x <= across && p.y >= 0 && p.y <= depthOf(sheet.picture) ? {} : { refused: 'Place.OffSheet', at: sheet };
    }
    return { refused: 'Place.NotHere' };
}
const said: Record<string, string> = {
    'Plan.UnknownMember': 'The plan is not written as the product reads it', 'Plan.TooManySheets': 'The plan has more sheets than its field allows', 'Plan.SheetTwice': 'A sheet stands in the plan twice', 'Plan.NameEmpty': 'A sheet has no name', 'Plan.NameTooLong': 'A sheet’s name is too long',
    'Plan.NameTwice': 'Two sheets have the same name', 'Plan.Character': 'A sheet’s name has a character nobody can see', 'Plan.PictureUnknown': 'A picture of the plan is not there', 'Plan.NoPicture': 'A file of the plan is no picture', 'Plan.PictureTooLarge': 'A picture of the plan is too large',
    'Plan.SmallTooLarge': 'A small picture of the plan is too large', 'Plan.SmallOther': 'A small picture of the plan shows something else', 'Plan.Proportions': 'The new picture of a sheet has other proportions: what is placed on it would stand somewhere else',
    'Place.UnknownMember': 'The place is not written as the product reads it', 'Place.NotHere': 'It may not be placed on this plan', 'Place.SheetGone': 'The sheet is not in the plan any more', 'Place.OffSheet': 'The place is beside the sheet',
};
/** Why a plan or a place was refused, in words; undefined: the code is not one of Tarol.Plans'. */
export const planProblem = (code: string): string | undefined => said[code];
/** Whether a refusal is about a plan or a place, and the name of the sheet it stands at: `plan.<its id>` in the answer. */
export function planProblemAt(errors: unknown, body: unknown): { input: string; part?: string } | undefined {
    const key = isObject(errors) ? Object.keys(errors).find(k => [errors[k]].flat().some(c => /^(Plan|Place)\./.test(String(c)))) : undefined; if (!key) return undefined;
    const input = key.split('.')[0]!, plan = isObject(body) ? body[input] : undefined, sheet = isPlan(plan) ? plan.sheets.find(s => plain(s.id) === key.slice(input.length + 1)) : undefined;
    return { input, ...(sheet?.name.trim() ? { part: sheet.name.trim() } : {}) };
}
