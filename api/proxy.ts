import { VercelRequest, VercelResponse } from '@vercel/node';
import axios from 'axios';
import https from 'https';

const httpsAgent = new https.Agent({ rejectUnauthorized: false });

export default async function handler(req: VercelRequest, res: VercelResponse) {
    let targetUrl = req.query.url as string;
    const base64 = req.query.base64;
    
    // Support OPTIONS request for CORS
    if (req.method === 'OPTIONS') {
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', '*');
        return res.status(200).end();
    }
    
    if (!targetUrl) {
        return res.status(400).send('Missing url parameter');
    }

    if (base64 === '1') {
        try {
            targetUrl = decodeURIComponent(escape(atob(targetUrl)));
        } catch (e) {
            targetUrl = Buffer.from(targetUrl, 'base64').toString('utf-8');
        }
    }

    let headers: any = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': '*/*'
    };

    if (req.query.headers) {
        try {
            const parsed = JSON.parse(req.query.headers as string);
            headers = { ...headers, ...parsed };
        } catch (e) {}
    }

    try {
        const response = await axios({
            method: req.method || 'GET',
            url: targetUrl,
            headers: headers,
            responseType: 'arraybuffer',
            httpsAgent,
            timeout: 10000,
            data: req.method === 'POST' ? req.body : undefined
        });

        if (response.headers['content-type']) {
            res.setHeader('Content-Type', response.headers['content-type']);
        }
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', '*');
        
        return res.status(response.status).send(response.data);
    } catch (e: any) {
        res.setHeader('Access-Control-Allow-Origin', '*');
        if (e.response) {
            return res.status(e.response.status).send(e.response.data);
        }
        return res.status(500).send(e.message);
    }
}
