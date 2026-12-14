const vm=require('vm'),fs=require('fs'),assert=require('assert'),path=require('path');
const root=path.resolve(__dirname,'..');
const script=fs.readFileSync(path.join(root,'index.html'),'utf8').match(/<script src="([^"]+)"/)[1];
const c=vm.createContext({localStorage:{getItem:()=>null},window:{location:{hash:''}},document:{querySelector:()=>({}),querySelectorAll:()=>[]},crypto:{randomUUID:()=> 'test'},Date,Intl});
vm.runInContext(fs.readFileSync(path.join(root,script),'utf8').split('els.form.addEventListener("submit"')[0],c);
const run=s=>vm.runInContext(s,c);
const near=(actual,expected)=>assert(Math.abs(actual-expected)<1e-7,`${actual} != ${expected}`);
run(`selectedOwnerId='self';owners.push({id:'family',name:'家族'});state.deposits=[
normalizeDeposit({ownerId:'self',currency:'JPY',principal:100000,annualRate:1,startDate:'2026-12-01',maturityDate:'2026-12-13'}),
normalizeDeposit({ownerId:'self',currency:'USD',principal:1000,fxRate:150,initialFxRate:100,annualRate:2,startDate:'2026-12-13',maturityDate:'2027-01-01'}),
normalizeDeposit({ownerId:'self',currency:'JPY',principal:200000,annualRate:1,startDate:'2026-12-12',maturityDate:'2027-01-20'}),
normalizeDeposit({ownerId:'family',currency:'JPY',principal:300000,annualRate:3,startDate:'2026-12-01',maturityDate:'2027-01-20'})];`);
const model=run('depositBalanceForecast(new Date(2026,11,12))');
assert.equal(model.days.length,30);assert.equal(model.rates.join(','),'1,2');assert.equal(model.days[0].total,300000);assert.equal(model.days[1].total,350000);assert.equal(model.days[20].total,200000);assert.equal(model.days[29].date.getFullYear(),2027);
run("selectedOwnerId='all'");assert.equal(run('depositBalanceForecast(new Date(2026,11,12)).days[0].total'),600000);
run("selectedOwnerId='family'");assert.equal(run('depositBalanceForecast(new Date(2026,11,12)).rates.join()'),'3');
run('state.deposits=[]');assert.equal(run('depositBalanceForecast().days[0].total'),0);
assert.equal(run('depositBalanceForecast(new Date(2028,1,28)).days[1].date.getDate()'),29);
console.log('PASS 30-day balance forecast: rate grouping, current FX, start/maturity dates, year/leap boundaries, owner aggregation and empty data');

run('depositHistoryYear=2028;depositHistoryMonth=2');assert.equal(run('depositHistoryPeriod().days'),29);assert.equal(run('depositBalanceForecast(new Date(2028,1,1),29).days.length'),29);assert.equal(run('dailyTermInterestForecast(new Date(2028,1,1),"all",29).days.length'),29);
run('depositHistoryYear=2026;depositHistoryMonth=2');assert.equal(run('depositHistoryPeriod().days'),28);run('depositHistoryMonth=1');assert.equal(run('depositHistoryPeriod().days'),31);

assert.equal(run("monthlyDailyAverage([{total:10},{total:0}])"),5);assert.equal(run("monthlyDailyAverage([])"),0);assert.equal(run("monthlyDailyAverage([{total:0.1},{total:0.2}])"),0.15000000000000002);
