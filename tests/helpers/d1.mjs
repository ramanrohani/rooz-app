import {DatabaseSync} from 'node:sqlite';
import {readdirSync,readFileSync} from 'node:fs';

export function database({legacy=false,onWrite=()=>{}}={}){
 const sql=new DatabaseSync(':memory:');
 for(const file of readdirSync('staging-migrations').filter(f=>f.endsWith('.sql')).sort())sql.exec(readFileSync('staging-migrations/'+file,'utf8'));
 if(legacy)sql.exec(readFileSync('tests/fixtures/legacy-telegram.sql','utf8'));
 const db={prepare(query){let params=[];return {
  bind(...args){params=args;return this},
  async first(){return sql.prepare(query).get(...params)||null},
  async all(){return {results:sql.prepare(query).all(...params)}},
  async run(){const result=sql.prepare(query).run(...params);onWrite(query,params,result);return {meta:{changes:Number(result.changes)}}},
  batchResult(){
   const statement=sql.prepare(query);
   if(statement.columns().length){
    const changes=()=>sql.prepare('SELECT total_changes() AS n').get().n;
    const before=changes(),results=statement.all(...params),meta={changes:changes()-before};
    if(meta.changes)onWrite(query,params,meta);
    return {success:true,results,meta};
   }
   const result=statement.run(...params);onWrite(query,params,result);
   return {success:true,results:[],meta:{changes:Number(result.changes)}};
  },
 }},async batch(statements){sql.exec('BEGIN IMMEDIATE');try{
   const results=[];
   for(const statement of statements)results.push(statement.batchResult?statement.batchResult():await statement.run());
   sql.exec('COMMIT');return results;
  }catch(error){sql.exec('ROLLBACK');throw error}}};
 return {sql,db};
}
