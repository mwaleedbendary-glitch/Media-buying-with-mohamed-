// Writes an automatic decision-log entry (original recommendation + prediction) when a plan is saved.
export function autoLog(db, { project_id, product_id = null, kind, title, recommendation, predicted = null, source_ref = null }) {
  return Number(db.prepare(`INSERT INTO decisions (project_id, product_id, kind, title, recommendation, predicted, source, source_ref)
    VALUES (?,?,?,?,?,?, 'auto', ?)`).run(project_id, product_id, kind, title, recommendation, predicted ? JSON.stringify(predicted) : null, source_ref).lastInsertRowid);
}
