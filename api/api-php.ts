import matchesHandler from './matches.js';
import scrapeHandler from './scrape.js';

export default async function handler(req: any, res: any) {
    if (req.query.action === 'scrape') {
        return scrapeHandler(req, res);
    }
    return matchesHandler(req, res);
}
