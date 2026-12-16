import { Router } from 'express';
import { getDb } from '../db/database.js';

const router = Router();

const MEDICAL_DISCLAIMER =
  'This offline guide provides general, reviewed first-aid information only and is NOT a substitute for professional emergency medical care.';

function mapArticle(row) {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    category: row.category,
    summary: row.summary,
    warningSigns: JSON.parse(row.warning_signs),
    steps: JSON.parse(row.steps),
    whenToSeekHelp: row.when_to_seek_help,
    contentVersion: row.content_version,
    reviewedBy: row.reviewed_by,
    reviewedAt: row.reviewed_at,
    offlineAvailable: Boolean(row.offline_available),
  };
}

router.get('/topics', (req, res) => {
  const db = getDb();
  const q = req.query.q ? String(req.query.q).trim().toLowerCase() : '';
  const category = req.query.category ? String(req.query.category).trim() : '';

  let rows = db.prepare('SELECT * FROM first_aid_articles ORDER BY title ASC').all();
  if (category && category !== 'all') {
    rows = rows.filter((r) => r.category.toLowerCase() === category.toLowerCase());
  }
  if (q) {
    rows = rows.filter(
      (r) =>
        r.title.toLowerCase().includes(q) ||
        r.summary.toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q) ||
        r.warning_signs.toLowerCase().includes(q) ||
        r.steps.toLowerCase().includes(q)
    );
  }

  res.json({
    disclaimer: MEDICAL_DISCLAIMER,
    topics: rows.map(mapArticle),
  });
});

router.get('/topics/:slug', (req, res) => {
  const db = getDb();
  const row = db.prepare('SELECT * FROM first_aid_articles WHERE slug = ?').get(req.params.slug);
  if (!row) {
    return res.status(404).json({ error: 'First-aid topic not found' });
  }
  res.json({
    disclaimer: MEDICAL_DISCLAIMER,
    topic: mapArticle(row),
  });
});

export default router;
