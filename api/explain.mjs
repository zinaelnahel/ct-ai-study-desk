import {createExplainHandler, createModel, createRateLimit} from '../lib/explain-service.js';

const handle = createExplainHandler({model: createModel(), rateLimit: process.env.VERCEL ? createRateLimit() : undefined});
export default {fetch: handle};
