// Formatted text (Tarol.RichText), as far as the lens needs it: a stored one read as words, plain words written as one, its mark,
// and what the model's rules say of plain paragraphs. The editor and the whole check are the product's own (@clorat/tarol-richtext).
import type { AggregateIR, CommandIR, EventIR, ExprIR, FieldIR, TextRulesIR, TypeIR } from '../../../Tarol-Language/packages/language/src/ir.js';

type Members = Record<string, unknown>;
interface Run { text?: string; target?: string; id?: string; alt?: string; link?: string }
interface Line { kind: string; level?: number; start?: number; runs?: Run[] }
export interface Part extends Line { id: string; image?: string; alt?: string; rows?: { cells: { lines: Line[] }[] }[] }
/** A formatted text as the product's JSON has it. */
export interface RawText { v: number; parts: Part[] }
const isObject = (x: unknown): x is Members => typeof x === 'object' && x !== null && !Array.isArray(x);
/** Whether a value of the product's JSON is a formatted text: nothing else is stored with a version and parts. */
export const isText = (x: unknown): x is RawText => isObject(x) && typeof x['v'] === 'number' && (Array.isArray(x['parts']) || x['v'] !== 1) && !('$type' in x);
export const isTextType = (t: TypeIR | undefined) => t?.kind === 'builtin' && t.name === 'FormattedText';

// ---- its one JSON: two texts are equal when it is, and the mark is made from it ----
const order = {
    text: ['v', 'parts'], part: ['id', 'kind', 'level', 'start', 'style', 'runs', 'image', 'alt', 'width', 'columns', 'head', 'rows', 'data'], column: ['id'], row: ['id', 'cells'],
    cell: ['lines'], line: ['kind', 'level', 'start', 'style', 'runs'], run: ['text', 'target', 'id', 'inline', 'data', 'alt', 'bold', 'italic', 'style', 'link'],
};
const inner: Partial<Record<string, keyof typeof order>> = { parts: 'part', runs: 'run', columns: 'column', rows: 'row', cells: 'cell', lines: 'line' };
const absent: Members = { bold: false, italic: false, head: false, alt: '', level: 0 };
const sorted = (x: unknown): string => Array.isArray(x) ? `[${x.map(sorted).join(',')}]` : isObject(x) ? `{${Object.keys(x).sort().map(k => `${JSON.stringify(k)}:${sorted(x[k])}`).join(',')}}` : JSON.stringify(x);
function write(x: Members, level: keyof typeof order): string {
    const known = order[level], all = [...known.filter(k => x[k] !== undefined && x[k] !== null && x[k] !== absent[k] && !(k === 'data' && isObject(x[k]) && !Object.keys(x[k]).length)), ...Object.keys(x).filter(k => !known.includes(k)).sort()];
    return `{${all.map(k => { const of = known.includes(k) ? inner[k] : undefined; return `${JSON.stringify(k)}:${of ? `[${(of === 'run' ? runs(x[k] as Members[]) : of === 'line' && !(x[k] as Members[]).length ? [{ kind: 'paragraph', runs: [] }] : x[k] as Members[]).map(y => write(y, of)).join(',')}]` : sorted(x[k])}`; }).join(',')}}`;
}
/** No empty run, and neighbours that look the same are one. */
function runs(all: Members[]): Members[] {
    const out: Members[] = [], look = (r: Members) => write({ ...r, text: '' }, 'run');
    for (const r of all) {
        if (r['text'] === '' && Object.keys(r).every(k => order.run.includes(k))) continue;
        const last = out.at(-1); if (typeof last?.['text'] === 'string' && typeof r['text'] === 'string' && look(last) === look(r)) out[out.length - 1] = { ...last, text: last['text'] + r['text'] }; else out.push(r);
    }
    return out;
}
const partJson = (p: Part) => write({ ...p, id: p.id ?? '', ...(p.kind === 'image' && (p as unknown as Members)['width'] === 100 ? { width: undefined } : {}) } as unknown as Members, 'part');
/** What stands beside the parts: a newer version's, kept as it is. */
const beside = (t: RawText | undefined, known: string[]) => Object.keys(t ?? {}).filter(k => !known.includes(k)).sort().map(k => `,${JSON.stringify(k)}:${sorted((t as unknown as Members)[k])}`).join('');
/** The text in normal form. One of a newer version has none here: it is kept as it is. */
export function textJson(t: RawText): string {
    if (t.v !== 1) return `{"v":${t.v}${beside(t, ['v'])}}`;
    const parts = t.parts.map(partJson); while (/^\{"id":"[^"]*","kind":"paragraph","runs":\[\]\}$/.test(parts.at(-1) ?? '')) parts.pop();
    return `{"v":1,"parts":[${parts.join(',')}]${beside(t, order.text)}}`;
}
/** The first 8 bytes of SHA-256, as Tarol's Mark() says them. By hand: the browser's own answers only later, and a model is worked out at once. */
export function markOf(json: string): string {
    const bytes = new TextEncoder().encode(json), n = bytes.length, block = new Uint8Array((n + 72) >> 6 << 6), view = new DataView(block.buffer), rot = (x: number, by: number) => x >>> by | x << 32 - by;
    block.set(bytes); block[n] = 0x80; view.setUint32(block.length - 8, Math.floor(n / 0x20000000)); view.setUint32(block.length - 4, n << 3);
    const h = [...first], w = new Int32Array(64);
    for (let at = 0; at < block.length; at += 64) {
        for (let i = 0; i < 64; i++) if (i < 16) w[i] = view.getInt32(at + i * 4); else { const a = w[i - 15]!, b = w[i - 2]!; w[i] = w[i - 16]! + (rot(a, 7) ^ rot(a, 18) ^ a >>> 3) + w[i - 7]! + (rot(b, 17) ^ rot(b, 19) ^ b >>> 10); }
        let [a, b, c, d, e, f, g, k] = h as [number, number, number, number, number, number, number, number];
        for (let i = 0; i < 64; i++) {
            const x = k + (rot(e, 6) ^ rot(e, 11) ^ rot(e, 25)) + (e & f ^ ~e & g) + rounds[i]! + w[i]! | 0, y = (rot(a, 2) ^ rot(a, 13) ^ rot(a, 22)) + (a & b ^ a & c ^ b & c) | 0;
            k = g; g = f; f = e; e = d + x | 0; d = c; c = b; b = a; a = x + y | 0;
        }
        [a, b, c, d, e, f, g, k].forEach((x, i) => { h[i] = h[i]! + x | 0; });
    }
    return h.slice(0, 2).map(x => (x >>> 0).toString(16).padStart(8, '0')).join('');
}
const primes = ((): number[] => { const p: number[] = []; for (let n = 2; p.length < 64; n++) if (p.every(x => n % x)) p.push(n); return p; })(), fraction = (x: number) => Math.floor((x - Math.floor(x)) * 2 ** 32) | 0;
const first = primes.slice(0, 8).map(p => fraction(Math.sqrt(p))), rounds = primes.map(p => fraction(Math.cbrt(p)));

// ---- as words ----
const runWords = (r: Run) => r.text ?? (r.target !== undefined ? `[${r.target}]` : r.alt ?? '[…]');
const lineWords = (l: Line) => (l.runs ?? []).map(runWords).join('');
/** A text as somebody reads it: a line for each part, its lists with their numbers. What a picture or a link leads to is only said. */
export function plainOf(t: RawText): string {
    if (t.v !== 1) return `[a text of version ${t.v}]`;
    const count = [0, 0, 0, 0, 0];
    return t.parts.map(p => {
        const at = p.kind === 'heading' ? 0 : Math.min(4, Math.max(0, p.level ?? 0)); count.fill(0, at + 1);
        if (p.kind === 'number') count[at] = p.start ?? count[at]! + 1; else if (p.kind === 'bullet' || at === 0) count[at] = 0;
        if (p.rows) return p.rows.map(r => r.cells.map(c => c.lines.map(lineWords).join(' ')).join(' | ')).join('\n');
        if (!p.runs) return `[${p.kind === 'image' ? `picture${p.alt ? `: ${p.alt}` : ''}` : p.alt ?? p.kind}]`;
        return `${p.kind === 'number' ? `${'   '.repeat(Math.max(0, at - 1))}${count[at]}. ` : p.kind === 'bullet' ? `${'   '.repeat(Math.max(0, at - 1))}- ` : ''}${lineWords(p)}`;
    }).join('\n').trimEnd();
}
const isPlain = (p: Part) => /^\{"id":"[^"]*","kind":"paragraph","runs":\[(\{"text":"(?:[^"\\]|\\.)*"\})?\]\}$/.test(partJson(p));
/** Its paragraphs when it has nothing else, or undefined: what a plain field can show without losing something. */
export const paragraphsOf = (t: RawText): string[] | undefined => t.v === 1 && Object.keys(t).every(k => k === 'v' || k === 'parts') && t.parts.every(isPlain) ? t.parts.map(lineWords) : undefined;

// ---- as a value of the model ----
/** A formatted text in the interpreter: equal when its JSON is, and read as its words. */
export class Formatted {
    readonly json: string;
    constructor(readonly raw: RawText) { this.json = textJson(raw); }
    get mark() { return markOf(this.json); }
    toString() { return plainOf(this.raw); }
}
export const emptyText = new Formatted({ v: 1, parts: [] });
let made = 0;
/** A new id for a part, as the editor gives one: two texts of the same words are not the same text. */
const fresh = () => (++made).toString(36).padStart(8, 'p');
/** Plain paragraphs as a formatted text. What was there before keeps its id, as in the editor. */
export function ofParagraphs(lines: string[], was?: RawText, id: () => string = fresh): RawText {
    const left = (was ? was.parts.filter(isPlain) : []).map(p => ({ id: p.id, words: lineWords(p) }));
    const kept = lines.map(l => { const i = left.findIndex(x => x.words === l); return i < 0 ? undefined : left.splice(i, 1)[0]!.id; });
    return { v: 1, parts: lines.map((l, i) => ({ id: kept[i] ?? id(), kind: 'paragraph', runs: l ? [{ text: l }] : [] })) };
}
/** What somebody typed into a plain field: every line is a paragraph, and empty lines only part them. */
export const typed = (s: string, was?: RawText, id?: () => string): RawText => ofParagraphs(s.split(/\r?\n/).filter(l => l.trim()), was, id);

// ---- what the model says of it ----
/** A command's text on its way into the store: the input and the stored field whose rules hold for it (the language's textWrites). */
export interface TextWrite { input: string; field: FieldIR; entity?: string; event: string }
export const textWrites = (a: AggregateIR, x: CommandIR): TextWrite[] => storedInputs(a, x, isTextType);
/** The fields of a type that an event's member ends up in: the one of its name, and those the event sets from it. */
export const setBy = (fields: FieldIR[], event: EventIR, member: string, is: (t: TypeIR) => boolean) => fields.filter(f => is(f.type) && !f.extern && (f.name === member || event.statements.some(s => s.kind === 'apply' && s.field === f.name && s.value.kind === 'path' && s.value.head === 'event' && s.value.segments.join('.') === member)));
/** The inputs of a type that a command stores as they are, and the field each is stored in. */
export function storedInputs(a: AggregateIR, x: CommandIR, is: (t: TypeIR) => boolean): TextWrite[] {
    if (x.inCode || x.does || a.extern || a.partial) return [];
    return x.emits.flatMap(e => {
        const entity = e.entity ? a.entities.find(y => y.name === e.entity) : undefined, event = (entity?.events ?? (e.entity ? [] : a.events)).find(y => y.name === e.event);
        return (event?.fields ?? []).filter(m => is(m.type)).flatMap(m => {
            const v = e.mappings.find(y => y.field === m.name)?.value, input = v?.kind === 'path' && v.head === 'input' && v.segments.length === 1 ? x.inputs.find(i => i.name === v.segments[0] && is(i.type)) : undefined;
            return !input ? [] : setBy(entity?.fields ?? a.fields, event!, m.name, is).map(field => ({ input: input.name, field, event: e.event, ...(entity ? { entity: entity.name } : {}) }));
        });
    });
}
/** Whether what a text newly leads to is looked up by code of the application (KnownTargets): a target, a picture, what an own kind names. */
export const looksUp = (f: FieldIR) => f.text !== undefined && f.text !== 'code' && !!(f.text.targets || f.text.images || f.text.blocks || f.text.inlines);
/** What the rules of a text allow besides paragraphs, in words. */
export function allows(r: TextRulesIR): string[] {
    const names = (what: string, l?: string[]) => l?.length ? [`${what} ${l.join(', ')}`] : [];
    return [...(r.headings?.length ? [`headings ${r.headings.length > 1 ? `${Math.min(...r.headings)} to ${Math.max(...r.headings)}` : r.headings[0]}`] : []), ...(r.lists ? ['lists'] : []), ...(r.tables ? ['tables'] : []), ...(r.images ? ['pictures'] : []), ...(r.bold ? ['bold'] : []), ...(r.italic ? ['italic'] : []),
        ...(r.webLinks ? ['web links'] : []), ...names('links to', r.targets), ...names('the paragraph styles', r.paragraphStyles), ...names('the text styles', r.textStyles), ...names('the blocks', r.blocks), ...names('in a line', r.inlines)];
}
/** Which inputs have to be the mark of which stored text (`input.startedFrom == mark(text)`): nobody types one, it comes with the text. */
export function marks(x: CommandIR, a: AggregateIR): Map<string, string> {
    const out = new Map<string, string>(), field = (e: ExprIR, n = 0): string | undefined => e.kind === 'call' && e.fn === 'mark' && e.args[0]?.kind === 'path' && e.args[0].head !== 'input' && !e.args[0].segments.length ? e.args[0].head
        : e.kind === 'path' && !e.segments.length && !n ? a.derived.filter(d => d.name === e.head).map(d => field(d.value, 1))[0] : undefined;
    const look = (e: ExprIR | undefined) => {
        if (e?.kind === 'not') look(e.operand); if (e?.kind !== 'binary') return; look(e.left); look(e.right);
        for (const [q, by] of [[e.left, e.right], [e.right, e.left]] as const) { const of = field(by); if (e.op === '==' && q.kind === 'path' && q.head === 'input' && q.segments.length === 1 && of) out.set(q.segments[0]!, of); }
    };
    for (const g of x.guards) look(g.condition); return out;
}

const never = /\u034f|\u17b4|\u17b5|[\p{VS}\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}\u115f\u1160\u2065\u2800\u3164\uffa0\ufff0-\ufff8\ufffc\ufdd0-\ufdef\u{e0000}-\u{e0fff}]/u;
/** Whether a character stands in it that nobody would see; \n and \t may stand in a line of a text, not in a name. */
export function hidden(s: string, breaks = true): boolean {
    let before = 0;
    for (const sign of s) {
        const c = sign.codePointAt(0)!, joins = c === 0x200c || c === 0x200d, looks = c === 0xfe0e || c === 0xfe0f;
        if (!(breaks && (sign === '\n' || sign === '\t')) && (never.test(sign) || (c & 0xfffe) === 0xfffe) && !(joins && before >= 0x590 && before !== 0x200c && before !== 0x200d) && !(looks && before !== 0xfe0e && before !== 0xfe0f && (before >= 0x2000 || /[#*0-9\xa9\xae]/.test(String.fromCodePoint(before))))) return true;
        before = c;
    }
    return false;
}
const length = (t: RawText) => t.parts.reduce((n, p) => n + [...(p.runs ?? []), ...(p.rows ?? []).flatMap(r => r.cells.flatMap(c => c.lines.flatMap(l => l.runs ?? [])))].reduce((m, r) => m + (r.text === undefined ? 1 : [...r.text].length), 0), 0);
/** What came of the check: the code it is refused with, or what only the product can say. Neither: it may be saved. */
export interface Checked { refused?: string; unknown?: string }
/**
 * The check a generated command makes before it records a text, for plain paragraphs: they always go, unless the text is too long or has a
 * character nobody sees. Whether anything else may stand there is the product's own check, and what it leads to is looked up in C#: said, never guessed.
 */
export function checkText(rules: TextRulesIR, text: Formatted, stored?: Formatted): Checked {
    if (text.json === stored?.json) return {};
    const was = new Set((stored?.raw.parts ?? []).map(partJson)), ids = new Set<string>(), { parts } = text.raw, before = stored?.raw.parts.length ?? 0, size = (t?: Formatted) => t ? new TextEncoder().encode(t.json).length : 0;
    if (text.raw.v !== 1 || stored && stored.raw.v !== 1) return { refused: 'Text.Version' };
    if (beside(text.raw, order.text) !== beside(stored?.raw, order.text)) return { refused: 'Text.Beside' };
    if (size(text) > Math.max(200_000, size(stored))) return { refused: 'Text.TooLarge' };
    if (parts.length > Math.max(1500, before)) return { refused: 'Text.TooManyParts' };
    // one that was there may stay where it stood: under another part its level could be wrong
    const under = (all: Part[], i: number) => all[i - 1]?.id, stood = new Map((stored?.raw.parts ?? []).map((p, i, all) => [p.id, under(all, i)]));
    const beyond = parts.find((p, i) => !isPlain(p) && (!was.has(partJson(p)) || !!p.level && stood.get(p.id) !== under(parts, i)));
    if (beyond) return { unknown: `whether the text may hold this ${beyond.kind === 'image' ? 'picture' : beyond.kind === 'paragraph' ? 'formatted paragraph' : beyond.kind} is checked by the product; the lens checks plain paragraphs` };
    for (const p of parts) {
        if (!/^[a-z0-9]{6,12}$/.test(p.id)) return { refused: 'Text.PartId' };
        if (ids.has(p.id)) return { refused: 'Text.PartTwice' }; ids.add(p.id);
        if (!was.has(partJson(p)) && hidden(lineWords(p))) return { refused: 'Text.Character' };
    }
    return rules.max !== undefined && length(text.raw) > Math.max(rules.max, stored ? length(stored.raw) : 0) ? { refused: 'Text.TooLong' } : {};
}
const said: Record<string, string> = {
    NotAllowed: 'The text may not hold this', StyleNotAllowed: 'The text may not have this style', TooLong: 'The text is longer than its field allows', TooLarge: 'The text is too large', Level: 'An item stands too deep', Character: 'The text has a character nobody can see',
    TargetUnknown: 'What the text leads to is not there, or not for this person', ImageUnknown: 'A picture of the text is not there, or not for this person', Address: 'This is no web address', TooManyImages: 'The text has too many pictures', Shape: 'The text is not written as the product reads it',
};
/** Why a text was refused, in words; undefined: the code is not one of Tarol.RichText's, or says enough itself. */
export const textProblem = (code: string) => code.startsWith('Text.') ? said[code.slice(5)] : undefined;
/** Whether a refusal is about a formatted text, and the words of the part it stands at: `text.wep004` in the answer. */
export function problemAt(errors: unknown, body: unknown): { input: string; part?: string } | undefined {
    const key = isObject(errors) ? Object.keys(errors).find(k => [errors[k]].flat().some(c => String(c).startsWith('Text.'))) : undefined; if (!key) return undefined;
    const [input, rest = ''] = [key.split('.')[0]!, key.split('.')[1]], text = isObject(body) ? body[input] : undefined, part = isText(text) ? text.parts.find(p => p.id === rest.split('/')[0]) : undefined;
    return { input, ...(part ? { part: plainOf({ v: 1, parts: [part] }) } : {}) };
}
