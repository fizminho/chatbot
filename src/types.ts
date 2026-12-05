export interface D1Result<T=unknown>{results?:T[];success?:boolean;meta?:{changes?:number;[key:string]:unknown}}
export interface D1PreparedStatement{bind(...values:unknown[]):D1PreparedStatement;first<T=Record<string,unknown>>():Promise<T|null>;all<T=Record<string,unknown>>():Promise<D1Result<T>>;run():Promise<D1Result>}
export interface D1Database{prepare(query:string):D1PreparedStatement;batch<T=unknown>(statements:D1PreparedStatement[]):Promise<D1Result<T>[]>}
export interface KVNamespace{get(key:string):Promise<string|null>;put(key:string,value:string,options?:{expirationTtl?:number}):Promise<void>}
export interface AssetFetcher{fetch(request:Request):Promise<Response>}
export interface Env{ASSETS:AssetFetcher;DB?:D1Database;CACHE?:KVNamespace;ACCESS_TEAM_DOMAIN?:string;ACCESS_AUD?:string;APP_ENV?:string;APP_VERSION?:string;GEMINI_API_KEY?:string;AI_OUTPUT_VALIDATION?:string;AI_OUTPUT_FORMAT_V2?:string;GEMINI_MODEL?:string;GEMINI_MODEL_FALLBACKS?:string;ILMU_API_KEY?:string;ILMU_BUDGET_RM?:string;ILMU_MAX_REQUEST_COST_RM?:string;DECISION_ENGINE_V2?:string;ACCOUNTING_V2?:string;LOSERS_AUTO_VOLATILITY?:string;LOSERS_PIPELINE_V2?:string;OANOR_API_KEY?:string}
