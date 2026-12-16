const vm=require('vm'),fs=require('fs'),assert=require('assert'),path=require('path');
const root=path.resolve(__dirname,'..');
const script=fs.readFileSync(path.join(root,'index.html'),'utf8').match(/<script src="([^"]+)"/)[1];
const c=vm.createContext({localStorage:{getItem:()=>null},window:{location:{hash:''}},document:{querySelector:()=>({}),querySelectorAll:()=>[]},crypto:{randomUUID:()=> 'test'},Date,Intl});
vm.runInContext(fs.readFileSync(path.join(root,script),'utf8').split('els.form.addEventListener("submit"')[0],c);
const run=s=>vm.runInContext(s,c);
const near=(actual,expected)=>assert(Math.abs(actual-expected)<1e-7,`${actual} != ${expected}`);
run(`selectedOwnerId='self';owners.push({id:'family',name:'家族'});state.deposits=[normalizeDeposit({currency:'JPY',principal:365000,annualRate:1,taxRate:0,startDate:'2026-01-01',maturityDate:'2026-02-01'}),normalizeDeposit({currency:'USD',principal:1000,annualRate:3.65,taxRate:0,initialFxRate:100,fxRate:200,conversionFxRate:110,startDate:'2026-01-01',maturityDate:'2026-01-16'})];fxLedger.byOwner={self:{realized:{'2026-01':{a:-200}},legacyRealized:99999,unrealized:99999,updatedAt:''},family:{realized:{'2026-01':{a:100}},legacyRealized:0,unrealized:0,updatedAt:''}};savingsLedger.byOwner={self:{interest:{'2026-01':{b:310}}},family:{interest:{'2026-01':{b:20}}}};`);
const model=run('dailyConfirmedProfit(2026,1)');assert.equal(model.days.length,31);near(model.days[0].values.termInterest,20);assert.equal(model.days[0].values.hedge,0);assert.equal(model.days[0].values.savingsInterest,0);near(model.days[15].values.depositFx,10015);near(model.days[15].total,10025);assert.equal(model.days[30].values.savingsInterest,310);assert.equal(model.days[30].values.hedge,-200);near(model.days[30].total,120);near(model.averageProfit,10585/31);near(model.days[0].cumulativeProfit,20);near(model.days[15].cumulativeProfit,10325);near(model.days[30].cumulativeProfit,10585);near(model.totalProfit,10585);
assert.equal(run("dailyConfirmedProfit(2026,1,'JPY').days[30].values.hedge"),0);assert.equal(run("dailyConfirmedProfit(2026,1,'USD').days[30].values.savingsInterest"),0);near(run("dailyConfirmedProfit(2026,1,'USD').totalProfit"),9965);
run("selectedOwnerId='all'");near(run('dailyConfirmedProfit(2026,1).days[30].total'),240);
assert.equal(run('dailyConfirmedProfit(2028,2).days.length'),29);
run("selectedOwnerId='self';state.deposits=[]");near(run('dailyConfirmedProfit(2026,1).totalProfit'),110);
run("fxLedger.byOwner.self.realized['2026-01'].a=-20000");near(run('dailyConfirmedProfit(2026,1).days[30].cumulativeProfit'),-19690);
near(run('dailyConfirmedProfit(2026,2).days[0].cumulativeProfit'),0);
console.log('PASS daily realized profit: net daily interest, maturity FX, month-end savings/FX, losses, owner/currency scope, month-to-date cumulative gains/losses and resets, zero balances and leap year');

near(model.totals.termInterest,460);near(model.totals.savingsInterest,310);near(model.totals.depositFx,10015);near(model.totals.hedge,-200);near(Object.values(model.totals).reduce((a,b)=>a+b,0),model.totalProfit);
