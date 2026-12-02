export const LOG_IDS = ['prestart', 'dewatering', 'ass', 'pipe', 'compaction', 'traffic', 'diary'];
export function emptyState() {
    return {
        settings: { theme: 'light', name: 'Alex Daly' },
        firstWeek: {},
        holdToday: { date: '', ticks: {} },
        toolboxDate: '',
        toolboxId: '',
        logs: {
            prestart: [],
            dewatering: [],
            ass: [],
            pipe: [],
            compaction: [],
            traffic: [],
            diary: [],
        },
        hours: [],
        quiz: { byCard: {}, byTopic: {} },
    };
}
function asRecord(value) {
    return value && typeof value === 'object' ? value : {};
}
function asLog(value) {
    if (!Array.isArray(value))
        return [];
    return value.filter((row) => {
        if (!row || typeof row !== 'object')
            return false;
        const item = row;
        return typeof item.id === 'string' && typeof item.date === 'string' && item.fields && typeof item.fields === 'object';
    });
}
/** Fill anything missing so an older backup still opens. */
export function normaliseState(raw) {
    const base = emptyState();
    const incoming = asRecord(raw);
    const settings = asRecord(incoming.settings);
    const logs = asRecord(incoming.logs);
    const quiz = asRecord(incoming.quiz);
    const hold = asRecord(incoming.holdToday);
    return {
        settings: {
            theme: settings.theme === 'dark' ? 'dark' : 'light',
            name: typeof settings.name === 'string' && settings.name.trim() ? settings.name : base.settings.name,
        },
        firstWeek: asStringBoolMap(incoming.firstWeek),
        holdToday: {
            date: typeof hold.date === 'string' ? hold.date : '',
            ticks: asStringBoolMap(hold.ticks),
        },
        toolboxDate: typeof incoming.toolboxDate === 'string' ? incoming.toolboxDate : '',
        toolboxId: typeof incoming.toolboxId === 'string' ? incoming.toolboxId : '',
        logs: {
            prestart: asLog(logs.prestart),
            dewatering: asLog(logs.dewatering),
            ass: asLog(logs.ass),
            pipe: asLog(logs.pipe),
            compaction: asLog(logs.compaction),
            traffic: asLog(logs.traffic),
            diary: asLog(logs.diary),
        },
        hours: Array.isArray(incoming.hours)
            ? incoming.hours.filter((row) => {
                if (!row || typeof row !== 'object')
                    return false;
                const item = row;
                return typeof item.id === 'string' && (item.kind === 'crew' || item.kind === 'plant') && typeof item.hours === 'number';
            })
            : [],
        quiz: {
            byCard: asTallyMap(quiz.byCard),
            byTopic: asTallyMap(quiz.byTopic),
        },
    };
}
function asStringBoolMap(value) {
    const record = asRecord(value);
    const out = {};
    for (const [key, item] of Object.entries(record)) {
        if (typeof item === 'boolean')
            out[key] = item;
    }
    return out;
}
function asTallyMap(value) {
    const record = asRecord(value);
    const out = {};
    for (const [key, item] of Object.entries(record)) {
        const tally = asRecord(item);
        const correct = typeof tally.correct === 'number' ? tally.correct : 0;
        const wrong = typeof tally.wrong === 'number' ? tally.wrong : 0;
        out[key] = { correct, wrong };
    }
    return out;
}
