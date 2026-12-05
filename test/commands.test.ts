import{describe,expect,it}from"vitest";import{CommandInputError,parseCommand}from"../src/commands";
describe("portfolio command parser",()=>{
 it("parses new positions and maps Bursa symbols",()=>expect(parseCommand("/newpos 0482.BMS 0482.BMS equity MYR Example Berhad")).toEqual({kind:"newpos",ticker:"0482.BMS",yahooSymbol:"0482.KL",assetType:"equity",currency:"MYR",name:"Example Berhad"}));
 it("parses MMF positions without a Yahoo symbol",()=>expect(parseCommand("/newpos CASH - mmf MYR Cash Fund")).toMatchObject({kind:"newpos",yahooSymbol:null,assetType:"mmf"}));
 it("parses buys and defaults fees to zero",()=>expect(parseCommand("/add NVDA 2 120.5")).toEqual({kind:"add",ticker:"NVDA",qty:2,price:120.5,fee:0}));
 it("parses sells with a fee",()=>expect(parseCommand("/sell NVDA 1 130 0.5")).toEqual({kind:"sell",ticker:"NVDA",qty:1,price:130,fee:0.5}));
 it("rejects negative or non-numeric values",()=>{expect(()=>parseCommand("/add NVDA -1 100")).toThrow(CommandInputError);expect(()=>parseCommand("/cash USD nope")).toThrow(CommandInputError)});
 it("parses manual USD/MYR rates for older USD transactions",()=>{expect(parseCommand("/fxrate 42 4.5123")).toEqual({kind:"fxrate",transactionId:42,rate:4.5123});expect(()=>parseCommand("/fxrate 0 4.5")).toThrow(CommandInputError);expect(()=>parseCommand("/fxrate 42 0")).toThrow(CommandInputError)});
 it("parses cash and NAV commands",()=>{expect(parseCommand("/cash MYR 250")).toEqual({kind:"cash",currency:"MYR",amount:250});expect(parseCommand("/nav MMF 1.02")).toEqual({kind:"nav",ticker:"MMF",price:1.02})});
 it("retires manual exit-policy commands",()=>expect(parseCommand("/exitpolicy 0480 50 100")).toEqual({kind:"unknown"}));
 it("validates import headers and rows",()=>expect(parseCommand("/import\nticker,yahoo_symbol,name,type,ccy,qty,avg_cost,vol_class\nNVDA,NVDA,NVIDIA,equity,USD,2,120,high")).toMatchObject({kind:"import",rows:[{ticker:"NVDA",qty:2,avgCost:120,volClass:"high"}]}));
 it("parses instrument configuration updates including quoted notes",()=>{
  expect(parseCommand('/instrument SPUS sellable=true lot_size=0.0001 fractional=true min_order_value=0.01 strategy=trend sector="Financial Services" benchmark=SPY next_event_date=2026-12-10 notes="Fractional shares enabled"')).toEqual({
   kind:"instrument",ticker:"SPUS",updates:{sellable:true,lotSize:0.0001,fractional:true,minOrderValue:0.01,strategy:"trend",sector:"Financial Services",benchmark:"SPY",nextEventDate:"2026-12-10",notes:"Fractional shares enabled"}
  });
 });
 it("allows viewing instrument configuration and rejects unknown setting names",()=>{
  expect(parseCommand("/instrument NVDA")).toEqual({kind:"instrument",ticker:"NVDA",updates:{}});
  expect(()=>parseCommand("/instrument NVDA magic=true")).toThrow(CommandInputError);
 });
  it("rejects invalid import headers",()=>expect(()=>parseCommand("/import\nticker,name\nNVDA,NVIDIA")).toThrow(CommandInputError));
});
