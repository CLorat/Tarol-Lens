// A declaration in plain sentences, written from the model: no text of its own, nothing guessed. [[id|text]] is a link.
import { spanText } from './interp.js';
import { allows, isTextType, looksUp, textWrites } from './texts.js';
import { allowsOn, existing, isPlanType, isPlaceType, mostOf, onPlans, placedBy, planWrites, thingWords } from './plans.js';
import { Graph, exprText, spaced, typeText } from './model.js';
import { readField, readInput, type AggregateIR, type ContextIR, type EntityIR, type ExprIR, type FieldIR, type OnPlanIR } from '../../../Tarol-Language/packages/language/src/ir.js';
const and = (l: string[], w = 'and') => l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} ${w} ${l.at(-1)}`;
export function say(e: ExprIR): string {
    switch (e.kind) {
        case 'binary': { const w: Record<string, string> = { '==': 'is', '!=': 'is not', '<': 'is below', '<=': 'is at most', '>': 'is more than', '>=': 'is at least', '+': 'plus', '-': 'minus', '*': 'times', '/': 'divided by', and: 'and', or: 'or' };
            if (e.right.kind === 'literal' && e.right.literal.kind === 'null') return `${say(e.left)} is ${e.op === '==' ? 'empty' : 'known'}`;
            if (e.op === '==' && e.left.kind === 'path' && e.left.head === 'input' && say(e.left) === say(e.right)) return `the ${say(e.left)} given is the one that is there`;
            return `${say(e.left)} ${w[e.op]} ${say(e.right)}`; }
        case 'not': return e.operand.kind === 'across' ? `no ${say(e.operand).replace(/^any /, '')}` : `not ${say(e.operand)}`;
        case 'path': return e.head === 'currentUser' ? 'the person doing it' : e.head === 'this' ? 'this one' : e.head === 'now' ? 'now' : spaced([...(e.head === 'input' || e.head === 'event' ? [] : [e.head]), ...e.segments].join('’s '));
        case 'stateIn': return `it is ${and(e.states, 'or')}`;
        case 'across': return `any of ${e.list} where ${say(e.where)}`;
        case 'call': return e.fn === 'isRole' ? `${say(e.args[0]!)} is a role of the model` : e.fn === 'mark' ? `the mark of ${say(e.args[0]!)}` : e.args[1]?.kind === 'lambda' ? `${e.fn} of ${say(e.args[0]!)} where ${say(e.args[1].body)}` : `${spaced(e.fn)}(${e.args.map(say).join(', ')})`;
        case 'if': return `${say(e.then)} if ${say(e.condition)}, else ${say(e.else)}`;
        default: return exprText(e);
    }
}
/** What a stored text may hold. */
const holds = (f: FieldIR) => f.text === 'code' ? `What ${spaced(f.name)} may hold is decided in C#.` : `${spaced(f.name).replace(/^./, y => y.toUpperCase())} is a formatted text: paragraphs${f.text && allows(f.text).length ? `, ${and(allows(f.text))}` : ' and nothing else'}${f.text?.max ? `, at most ${f.text.max} characters` : ''}.`;
const upper = (s: string) => s.replace(/^./, y => y.toUpperCase());
/** What a stored plan or place allows, and which commands change it. */
function onPlan(c: ContextIR, a: AggregateIR, f: FieldIR, entity: EntityIR | undefined, N: (i: string) => string): string[] {
    const { put, off } = placedBy(c, a, f, entity), name = (l: { name: string }[], w?: string) => and(l.map(x => N(`cmd:${c.name}.${x.name}`)), w), what = entity ? `a ${spaced(entity.name)}` : 'it', s = `${upper(spaced(f.name))}${entity ? ` of a ${spaced(entity.name)}` : ''} ${allowsOn(f)}.`;
    if (isPlanType(f.type)) return [s, ...(put.length ? [`${name(put)} change${put.length > 1 ? '' : 's'} the plan as a whole, and what shows a picture of it keeps that.`] : [])];
    const first = put.filter(x => x.kind === 'create' || x.emits.some(e => e.entity === entity?.name && entity?.events.find(y => y.name === e.event)?.role === 'creates')), moves = put.filter(x => !first.includes(x));
    return [s, ...(first.length ? [`${name(first, 'or')} may give a new one its place.`] : []), ...(moves.length ? [`${name(moves)} place${moves.length > 1 ? '' : 's'} ${what} and move${moves.length > 1 ? '' : 's'} it.`] : []), ...(off.length ? [`${name(off)} take${off.length > 1 ? '' : 's'} ${what} off the plan.`] : ['Nothing takes it off the plan again.'])];
}
const offers = (p: OnPlanIR, c: string, N: (i: string) => string) => { const l = [p.put, p.takeOff].filter(x => x !== undefined).map(x => N(`cmd:${c}.${x}`)); return l.length ? `, and offers ${and(l)} there` : ''; };
export function words(g: Graph, id: string, lang: string): string[] {
    const L = (i: string, t?: string) => { const x = g.items.get(i); return x ? `[[${i}|${t ?? x.labels[lang] ?? x.name}]]` : t ?? i; };
    const N = (i: string) => { const x = g.items.get(i); return x ? `[[${i}|${x.name}]]` : i; };
    const out: string[] = [];
    const cmd = g.commands.get(id), ev = g.events.get(id), ag = g.aggregates.get(id), li = g.lists.get(id), vi = g.views.get(id);
    if (cmd) {
        const { c, x, a } = cmd, agg = `agg:${c.name}.${a.name}`, who = g.runners(id);
        if (x.reactsTo) { const e = `evt:${x.reactsTo.context ?? c.name}.${x.reactsTo.aggregate}.${x.reactsTo.event}`; out.push(`Runs by itself ${x.reactsTo.due ? `at the time ${N(e)} names (${x.reactsTo.due})` : `right after ${N(e)}`}${x.reactsTo.forEach ? ', once for each entry' : ''}.`); }
        if (x.schedule) out.push(`Runs on a schedule (${x.schedule.cron}${x.schedule.zone ? ', ' + x.schedule.zone : ''}).`);
        if (who.length) out.push(`${and(who.map(w => N(w.role) + (w.when ? ' (own only)' : '')), 'or')} may ${x.kind === 'create' ? 'use it to create a new' : x.kind === 'orStart' ? 'use it on the' : 'use it on a'} ${L(agg)}.`);
        else if (!x.internal && !x.reactsTo && !x.schedule) out.push('No role may use it.');
        if (x.signIn) out.push(`Whoever uses it signed in at most ${spanText(x.signIn.maxAgeMs)} ago${x.signIn.factors.length ? `, with ${and(x.signIn.factors, 'or')}` : x.signIn.secondFactor ? ', with a second factor' : ''}.`);
        const help = x.help[lang] ?? x.help['en']; if (help) out.push(`Its form says: “${help}”`);
        if (x.transitions) out.push(`Only while it is ${and(x.transitions.from, 'or')}.`);
        for (const r of x.reads) { const other = L(`agg:${r.context}.${r.aggregate}`), by = readInput(r), own = readField(r); if (own) out.push(`Looks at the ${other} this ${a.name} names (${spaced(own)}): whoever uses it doesn’t say which one.`); else if (by) out.push(`Looks at the ${other} whoever uses it names (${spaced(by)}).`); }
        for (const r of existing(a, x)) out.push(`Is about one ${spaced(r.entity.name)} of this ${a.name}, named by ${say(r.at)}: refused when it is not there any more.`);
        for (const s of x.skips) out.push(`Does nothing if ${say(s)}.`);
        for (const q of x.guards) { const err = c.errors.find(e => e.name === q.error.name && e.aggregate === q.error.aggregate); out.push(`${q.condition ? `Refused unless ${say(q.condition)}` : 'Checked by C# code'}: “${err?.labels[lang] ?? err?.labels['en'] ?? q.error.name}”`); }
        if (!x.internal && x.inputs.some(f => isTextType(f.type))) out.push('Takes a request as long as the longest text; commands without one take a short one.');
        for (const w of textWrites(a, x)) if (w.field.text !== undefined && w.field.text !== 'code') {
            const r = w.field.text, looked = [...(r.targets ?? []).map(t => `a ${t}`), ...(r.images ? ['a picture'] : []), ...(r.blocks || r.inlines ? ['what a block of the application’s own names'] : [])];
            out.push(`Refused when ${spaced(w.input)} has something new that ${spaced(w.field.name)} may not hold; what was there may stay.`); if (looked.length) out.push(`Whether the things it newly names (${and(looked)}) are there for this person is looked up by C# code (KnownTargets).`);
            if (r.images) out.push('What it records keeps the pictures of its text; an upload that nothing keeps is deleted after a while.');
        }
        for (const w of planWrites(a, x)) {
            const f = w.field, name = spaced(w.input);
            if (isPlanType(f.type)) out.push(`Refused when ${name} has more than ${mostOf(f)} sheet${mostOf(f) > 1 ? 's' : ''}, a sheet without a name of its own, or a new picture with other proportions; what was there may stay.`, 'How large a picture is, the product reads from its file. What it records keeps the pictures of its plan; an upload that nothing keeps is deleted after a while.');
            else out.push(f.place === 'code' ? `Whose plan ${name} may be on is decided in C#.` : `${x.inputs.find(i => i.name === w.input)?.type.optional ? `${upper(name)} may be left out. When it is given, r` : 'R'}efused unless ${name} is on a sheet of ${(f.place ?? []).map(thingWords).join(', or of ')}. Which one that is stands in what is stored, never in the request${x.emits.some(e => e.event === w.event && e.entity === w.entity && e.at) || !w.entity ? '; a place that stays may stay, even when its sheet is gone' : ''}.`);
        }
        for (const e of x.emits) for (const f of (e.entity ? a.entities.find(y => y.name === e.entity)?.fields : a.fields) ?? []) if (isPlaceType(f.type) && placedBy(c, a, f, a.entities.find(y => y.name === e.entity)).off.includes(x)) out.push(`Takes ${e.entity ? `the ${spaced(e.entity)}` : 'it'} off the plan.`);
        x.emits.forEach(e => { const i = g.eventOf(c, x, e), to = g.events.get(i)?.e.to; out.push(`${e.when ? `If ${say(e.when)}, r` : e.otherwise ? 'Otherwise r' : 'R'}ecords ${L(i)}${to ? `; the ${a.name} becomes ${to}` : ''}.`); });
        if (x.inCode || x.does || x.loads) out.push('Part of it is written by hand in C#.');
    } else if (ev) {
        const by = g.raisedBy(id), then = g.reactions.get(id) ?? [];
        out.push(`Something that happened to a ${N(g.items.get(id)!.of!)}, recorded by ${and(by.map(N), 'or') || 'nothing in the model'}.`);
        if (ev.e.to) out.push(`Moves it to ${ev.e.to}.`);
        if (then.length) out.push(`Then ${and(then.map(N))} run${then.length === 1 ? 's' : ''} by itself.`);
        const kept = ev.e.fields.filter(f => isPlanType(f.type)); if (kept.length) out.push(`Keeps the pictures of its ${and(kept.map(f => spaced(f.name)))}: they stay as long as it does.`);
        if (ev.e.version > 1) out.push(`Its shape changed: this is version ${ev.e.version}, and older ones are read as this one.`);
        const old = [...new Set(ev.e.upcasts.flatMap(u => u.event ?? []))]; if (old.length) out.push(`It was called ${and(old)} before, and what was stored as that is read as this one.`);
    } else if (ag) {
        const { c, a } = ag;
        out.push(`Has ${a.fields.length} fields${a.states.length ? `, and is always one of: ${and(a.states.map(s => s.labels[lang] ?? s.name), 'or')}` : ''}.`);
        if (a.perTenant) out.push('There is one per tenant.');
        for (const u of a.unique) out.push(`No two share the same ${and(u.fields.map(spaced))}${u.released.length ? `, until ${and(u.released, 'or')}` : ''}.`);
        if (a.frozen) out.push(`Once ${and(a.frozen.states, 'or')}, nothing changes it any more.`);
        for (const f of [...a.fields, ...a.entities.flatMap(e => e.fields)]) if (isTextType(f.type) && f.text !== undefined) out.push(holds(f));
        for (const [e, fields] of [[undefined, a.fields] as const, ...a.entities.map(e => [e, e.fields] as const)]) for (const f of fields) if (onPlans(f.type)) out.push(...onPlan(c, a, f, e, N));
        const refs = a.fields.filter(f => f.type.kind === 'id'); if (refs.length) out.push(`Points to ${and([...new Set(refs.map(f => f.type.kind === 'id' ? N(`agg:${f.type.context}.${f.type.aggregate}`) : ''))])}.`);
    } else if (li || vi) {
        const c = (li?.c ?? vi!.c).name, name = li?.l.name ?? vi!.v.name, of = `agg:${c}.${li?.l.aggregate ?? vi!.v.aggregate}`, s = g.screensOf(name, c), r = g.readers(id);
        out.push(`${li ? 'Shows many' : 'Shows one'} ${L(of)}${li?.l.forCaller ? ', only the caller’s own' : ''}.`);
        out.push(r.length ? `${and(r.map(w => N(w.role) + (w.when ? ' (own only)' : '')))} can read it.` : 'No role reads it.');
        if (s.length) out.push(`On the screen${s.length > 1 ? 's' : ''} ${and(s.map(x => L(x)))}.`);
        if (li?.l.search.length) out.push(`A text in ${and(li.l.search.map(spaced), 'or')} finds a row.`);
        for (const p of new Set((li?.l.columns ?? []).flatMap(k => k.spot?.place ?? []))) out.push(`Can be asked for what is on one thing’s plan, or on one sheet of it (${p}Of, ${p}Sheet).`);
        for (const r of vi?.v.related ?? []) if (r.plan) out.push(`Shows the rows of ${N(g.listId(r.list, c))} on its plan${offers(r.plan, c, N)}.`);
        for (const e of vi?.v.entries ?? []) out.push(`Shows its ${spaced(e.field)} on the plan${offers(e.plan, c, N)}.`);
        for (const r of vi?.v.rowActions ?? []) out.push(`Offers ${N(`cmd:${c}.${r.command}`)} on a row of ${spaced(r.field)}${r.when ? `, where ${spaced(r.when)}` : ''}.`);
        const hidden = li?.l.columns.filter(k => k.hidden && !k.spot) ?? []; if (hidden.length) out.push(`Carries ${and(hidden.map(k => spaced(k.name)))}, which the page’s list doesn’t show.`);
        for (const k of li?.l.columns ?? []) if (k.rollup) out.push(`${spaced(k.name).replace(/^./, y => y.toUpperCase())}: ${k.rollup.kind === 'collect' ? 'gathers' : k.rollup.kind + ' over'} ${N(g.listId(k.rollup.list, c))}${k.rollup.where ? ` where ${say(k.rollup.where)}` : ''}.`);
    } else if (id.startsWith('role:')) {
        const run = [...g.commands.keys()].filter(k => g.runners(k).some(r => r.role === id));
        out.push(`May do ${run.length} things: ${and(run.slice(0, 8).map(N))}${run.length > 8 ? ' …' : ''}.`);
    } else if (id.startsWith('screen:')) {
        const [c, n] = id.slice(7).split('.') as [string, string], s = g.p.model.contexts.find(x => x.name === c)!.screens.find(x => x.name === n)!;
        out.push(`At ${s.route}. Shows ${and(s.shows.map(x => N(`${x.kind}:${c}.${x.name}`)))}.`); if (s.actions.length) out.push(`Offers ${and(s.actions.map(x => N(`cmd:${c}.${x}`)))}.`);
    } else if (id.startsWith('find:')) {
        const [c, n] = [id.slice(5, id.indexOf('.')), id.slice(id.indexOf('.') + 1)], f = g.p.model.contexts.find(x => x.name === c)!.findings.find(x => x.code === n)!;
        out.push(`Something allowed that shouldn’t stay so: a ${N(`agg:${c}.${f.aggregate}`)} where ${f.condition ? say(f.condition).replaceAll(`${f.item}’s `, '') : 'C# code says so'}.`); if (f.labels[lang] ?? f.labels['en']) out.push(`It reads: “${f.labels[lang] ?? f.labels['en']}”`);
    } else if (id.startsWith('rule:')) {
        const [c, n] = id.slice(5).split('.') as [string, string], r = g.p.model.contexts.find(x => x.name === c)!.rules.find(x => x.name === n)!;
        out.push(`Takes ${and(r.params.map(q => `${spaced(q.name)} (${typeText(q.type)})`))} and gives ${typeText(r.returns)}${r.formula ? `: ${say(r.formula)}` : ', worked out in C#'}.`);
    }
    return out;
}
export interface Smell { id: string; text: string; group: string }
/** What stands out: things the model allows but that lead nowhere. */
export function smells(g: Graph): Smell[] {
    const s: Smell[] = [], hits = g.p.coverage.hits, tests = g.p.coverage.total > 0;
    for (const [id, { c, x, a }] of g.commands) {
        if (!g.runners(id).length && !x.internal && !x.reactsTo && !x.schedule) s.push({ id, text: 'No role may run it', group: 'Leads nowhere' });
        else if (!x.internal && !x.schedule && !x.reactsTo && !g.screensOf(x.name, c.name).length) s.push({ id, text: 'Only through the API', group: 'On no screen' });
        if (tests) for (const q of x.guards) if (!hits[`guard:${id.slice(4)}.${q.name}:refused`]) s.push({ id, text: `No test is refused by “${spaced(q.name)}”`, group: 'Not tested' });
        if (x.inCode || x.does || x.loads || x.guards.some(q => q.inCode)) s.push({ id, text: 'Partly written in C#', group: 'Written in C#' });
        else if (planWrites(a, x).some(w => w.field.place === 'code')) s.push({ id, text: 'Whose plan a place may be on is decided in C#', group: 'Written in C#' });
        else if (textWrites(a, x).some(w => looksUp(w.field))) s.push({ id, text: 'What a text leads to is looked up in C#', group: 'Written in C#' });
    }
    for (const c of g.p.model.contexts) for (const r of c.rules) if (r.inCode) s.push({ id: `rule:${c.name}.${r.name}`, text: `Rule in C#, ${r.examples.length} examples`, group: 'Written in C#' });
    for (const [id, { a, e }] of g.events) { if (!g.raisedBy(id).length && e.name !== 'Started') s.push({ id, text: 'Nothing raises it', group: 'Leads nowhere' }); void a; }
    for (const [id, { c, l }] of g.lists) if (!g.screensOf(l.name, c.name).length && !g.readers(id).length) s.push({ id, text: 'No role reads it and no screen shows it', group: 'Leads nowhere' });
    if (tests) for (const [id, { c, a }] of g.aggregates) for (const m of g.moves(id)) for (const f of m.from.length ? m.from : ['']) if (!hits[`move:${c.name}.${a.name}.${f}>${m.to}:${g.items.get(m.command)!.name}`]) s.push({ id: m.command, text: f ? `No test goes from ${f} to ${m.to} with it` : `No test creates ${a.name} with it`, group: 'Not tested' });
    return s.filter((x, i) => s.findIndex(y => y.id === x.id && y.text === x.text) === i);
}
