import { describe, expect, it, vi } from "vitest";
import { executeCommand } from "../src/portfolio";
import type { D1Database, D1PreparedStatement } from "../src/types";

function holdingDb(ticker:string,asset_type:string):D1Database{
 const first=vi.fn(async()=>({ticker,asset_type,currency:"MYR",qty:2507.8502,avg_cost:1.01,yahoo_symbol:null,name:"Maybank Retail Money Market-I Fund",manual_price:1.0169,vol_class:"low"}));
 const statement={bind(){return statement},first,async all(){return{results:[]}},async run(){return{success:true,meta:{changes:0}}}} as unknown as D1PreparedStatement;
 return {prepare:vi.fn(()=>statement),batch:vi.fn(async()=>[])} as unknown as D1Database;
}

describe("position sellability safeguards",()=>{
 it("blocks a sell for the user's explicitly non-sellable Maybank fund before any write",async()=>{
  const db=holdingDb("18003765.FD","mmf");
  await expect(executeCommand(db,{kind:"sell",ticker:"18003765.FD",qty:100,price:1.0169,fee:0})).rejects.toThrow("18003765.FD is marked non-sellable");
  expect(db.batch).not.toHaveBeenCalled();
 });
 it("keeps normal equity holdings eligible for the normal sell flow",async()=>{
  const db=holdingDb("AAPL","equity");
  await expect(executeCommand(db,{kind:"sell",ticker:"AAPL",qty:10000,price:200,fee:0})).rejects.toThrow("Cannot sell");
  expect(db.batch).not.toHaveBeenCalled();
 });
});
