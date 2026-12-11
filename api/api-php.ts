import matchesHandler from './matches.js';
import scrapeHandler from './scrape.js';
import { resolveFootfyConfig } from './_scraper.js';

export default async function handler(req: any, res: any) {
    const action = req.query.action;
    if (action === 'scrape') {
        return scrapeHandler(req, res);
    }
    if (action === 'resolve_config' || action === 'resolve') {
        let targetUrl = typeof req.query.url === 'string' ? req.query.url : '';
        if (req.query.base64 && targetUrl) {
            try {
                targetUrl = Buffer.from(targetUrl, 'base64').toString('utf-8');
            } catch {}
        }
        const resolved = await resolveFootfyConfig(targetUrl);
        if (action === 'resolve') {
            return res.redirect(302, resolved.url || targetUrl);
        }
        return res.json(resolved);
    }
    return matchesHandler(req, res);
}

