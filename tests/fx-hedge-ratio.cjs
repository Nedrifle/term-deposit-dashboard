const vm=require('vm'),fs=require('fs'),assert=require('assert'),path=require('path');
const root=path.resolve(__dirname,'..');
const script=fs.readFileSync(path.join(root,'index.html'),'utf8').match(/<script src="([^"]+)"/)[1];
const c=vm.createContext({localStorage:{getItem:()=>null},window:{location:{hash:''}},document:{querySelector:()=>({}),querySelectorAll:()=>[]},crypto:{randomUUID:()=> 'test'},Date,Intl});
vm.runInContext(fs.readFileSync(path.join(root,script),'utf8').split('els.form.addEventListener("submit"')[0],c);
const run=s=>vm.runInContext(s,c);
const near=(actual,expected)=>assert(Math.abs(actual-expected)<1e-7,`${actual} != ${expected}`);
run(`selectedOwnerId='self';owners.push({id:'family',name:'家族'});state.deposits=[
normalizeDeposit({ownerId:'self',currency:'USD',principal:100000,startDate:'2026-12-01',maturityDate:'2027-01-01'}),
normalizeDeposit({ownerId:'family',currency:'USD',principal:50000,startDate:'2026-12-01',maturityDate:'2027-01-01'}),
normalizeDeposit({currency:'JPY',principal:999999,startDate:'2026-12-01',maturityDate:'2027-01-01'}),
normalizeDeposit({currency:'USD',principal:90000,startDate:'2026-12-01',maturityDate:'2026-12-11'}),
normalizeDeposit({currency:'USD',principal:90000,startDate:'2026-12-12',maturityDate:'2027-01-01'})];
fxLedger.byOwner={self:{realized:{},legacyRealized:0,unrealized:999999,updatedAt:'',principalUsd:80000},family:{realized:{},legacyRealized:0,unrealized:0,updatedAt:'',principalUsd:10000}};`);
assert.equal(run('fxHedgeRatio(new Date(2026,11,11)).depositPrincipal'),100000);
assert.equal(run('fxHedgeRatio(new Date(2026,11,11)).ratio'),80);
run("selectedOwnerId='all'");near(run('fxHedgeRatio(new Date(2026,11,11)).ratio'),60);
run("selectedOwnerId='family';fxOwnerData('family').principalUsd=100000");assert.equal(run('fxHedgeRatio(new Date(2026,11,11)).ratio'),200);
run("delete fxOwnerData('family').principalUsd");assert.equal(run('fxHedgeRatio(new Date(2026,11,11)).ratio'),0);
assert.equal(run('fxHedgeRatio(new Date(2027,0,1)).ratio'),null);
console.log('PASS hedge ratio: USD quantity basis, active dates, maturity/future/JPY exclusions, owner totals, overhedge, missing legacy principal and zero denominator');
