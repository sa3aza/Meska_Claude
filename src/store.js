/* ============================================================
   Persistence: Supabase, with a localStorage copy as an offline fallback.

   The app keeps working on one in-memory `state` object. load() turns the
   Supabase tables into that shape; save() turns it back into rows and sends
   only what changed since the last successful sync (upserts + deletes).
   Per-device preferences (theme, current user, open board) stay in
   localStorage and are never sent to the database.
   ============================================================ */
import { createClient } from '@supabase/supabase-js';

const CACHE_KEY = 'flowlane:v1';
const PREFS_KEY = 'flowlane:prefs';
// Upsert parents before children; delete children before parents.
const TABLES = ['boards', 'board_columns', 'tasks', 'activity'];

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
export const supabase = url && key ? createClient(url, key) : null;
if (!supabase) console.warn('Supabase env vars are missing; Flowlane is saving to this browser only.');

/** Row JSON last confirmed in the database, per table: Map<id, json>. */
let synced = Object.fromEntries(TABLES.map(t => [t, new Map()]));
let queue = Promise.resolve();
let onError = () => {};

const iso = ms => new Date(ms || Date.now()).toISOString();
const ms  = ts => (ts ? Date.parse(ts) : Date.now());

/* ---------- state <-> rows ---------- */
function toRows(state){
  const rows = Object.fromEntries(TABLES.map(t => [t, []]));
  state.boards.forEach((b, bi) => {
    rows.boards.push({ id:b.id, name:b.name, position:bi });
    b.columns.forEach((c, ci) => rows.board_columns.push({
      id:c.id, board_id:b.id, title:c.title, position:ci, collapsed:!!c.collapsed }));
    b.tasks.forEach((t, ti) => rows.tasks.push({
      id:t.id, board_id:b.id, column_id:t.colId, position:ti,
      title:t.title, description:t.desc || '', priority:t.priority || 'medium',
      assignee:t.assignee || null, due:t.due || null, labels:t.labels || [],
      checklist:t.checklist || [], comments:t.comments || [], attachments:t.attachments || [],
      archived:!!t.archived, created_at:iso(t.createdAt), updated_at:iso(t.updatedAt) }));
    (b.activity || []).forEach(a => rows.activity.push({
      id:a.id, board_id:b.id, who:a.who || null, text:a.text, at:iso(a.at) }));
  });
  return rows;
}

function fromRows({ boards, board_columns, tasks, activity }){
  const byPos = (a, b) => a.position - b.position;
  return {
    boards: [...boards].sort(byPos).map(b => ({
      id:b.id, name:b.name,
      columns: board_columns.filter(c => c.board_id === b.id).sort(byPos)
        .map(c => ({ id:c.id, title:c.title, collapsed:c.collapsed })),
      tasks: tasks.filter(t => t.board_id === b.id).sort(byPos).map(t => ({
        id:t.id, colId:t.column_id, title:t.title, desc:t.description, priority:t.priority,
        assignee:t.assignee, due:t.due || '', labels:t.labels || [],
        checklist:t.checklist || [], comments:t.comments || [], attachments:t.attachments || [],
        archived:t.archived, createdAt:ms(t.created_at), updatedAt:ms(t.updated_at) })),
      activity: activity.filter(a => a.board_id === b.id)
        .sort((x, y) => Date.parse(y.at) - Date.parse(x.at))
        .map(a => ({ id:a.id, who:a.who, text:a.text, at:ms(a.at) }))
    }))
  };
}

function remember(rows){
  synced = Object.fromEntries(TABLES.map(t => [t, new Map(rows[t].map(r => [r.id, JSON.stringify(r)]))]));
}

/* ---------- sync ---------- */
async function push(rows){
  const changed = {}, removed = {};
  for (const t of TABLES){
    const ids = new Set(rows[t].map(r => r.id));
    changed[t] = rows[t].filter(r => synced[t].get(r.id) !== JSON.stringify(r));
    removed[t] = [...synced[t].keys()].filter(id => !ids.has(id));
  }
  for (const t of TABLES){
    if (!changed[t].length) continue;
    const { error } = await supabase.from(t).upsert(changed[t]);
    if (error) throw error;
    changed[t].forEach(r => synced[t].set(r.id, JSON.stringify(r)));
  }
  for (const t of [...TABLES].reverse()){
    if (!removed[t].length) continue;
    const { error } = await supabase.from(t).delete().in('id', removed[t]);
    if (error) throw error;
    removed[t].forEach(id => synced[t].delete(id));
  }
}

function readJSON(k){ try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch { return null; } }
function writeJSON(k, v){ try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full or blocked */ } }

export const Store = {
  /** Called with the error when a save to Supabase fails. */
  onSyncError(fn){ onError = fn; },

  /** Returns { state, source } where source is 'supabase', 'local' or 'none'. */
  async load(){
    const cached = readJSON(CACHE_KEY);
    const prefs  = readJSON(PREFS_KEY) || {};
    if (!supabase) return { state: cached, source: cached ? 'local' : 'none' };
    try {
      const results = await Promise.all(TABLES.map(t => supabase.from(t).select('*')));
      const failed = results.find(r => r.error);
      if (failed) throw failed.error;
      const data = Object.fromEntries(TABLES.map((t, i) => [t, results[i].data]));
      if (!data.boards.length){
        // Empty database: upload whatever this browser already had (or the seed).
        return { state: cached, source: 'none' };
      }
      remember(data);
      const state = fromRows(data);
      // Re-derive the rows from the parsed state so the first save is a no-op.
      remember(toRows(state));
      Object.assign(state, {
        activeBoardId: prefs.activeBoardId || cached?.activeBoardId,
        theme: prefs.theme || cached?.theme,
        me: prefs.me || cached?.me
      });
      return { state, source: 'supabase' };
    } catch (err){
      console.error('Could not load from Supabase:', err);
      return { state: cached, source: 'local', error: err };
    }
  },

  /** Saves a snapshot of `state`. Saves run one at a time, in order. */
  save(state){
    writeJSON(CACHE_KEY, state);
    writeJSON(PREFS_KEY, { activeBoardId: state.activeBoardId, theme: state.theme, me: state.me });
    if (!supabase) return queue;
    const rows = toRows(state);          // snapshot now; state keeps changing
    queue = queue.then(() => push(rows)).catch(err => {
      console.error('Could not save to Supabase:', err);
      onError(err);                       // unsynced rows are retried on the next save
    });
    return queue;
  }
};
