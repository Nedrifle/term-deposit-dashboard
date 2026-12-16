const vm=require('vm'),fs=require('fs'),assert=require('assert'),path=require('path');
const root=path.resolve(__dirname,'..');
const script=fs.readFileSync(path.join(root,'index.html'),'utf8').match(/<script src="([^"]+)"/)[1];
const storage=new Map([['unrelated-app','do not export']]);let failOnce=false;
const c=vm.createContext({localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>{if(failOnce&&k==='term-deposit-fx-ledger-v1'){failOnce=false;throw Error('quota')}storage.set(k,v)},removeItem:k=>storage.delete(k)},window:{location:{hash:''}},document:{querySelector:()=>({}),querySelectorAll:()=>[]},crypto:{randomUUID:()=> 'test'},Date,Intl});
vm.runInContext(fs.readFileSync(path.join(root,script),'utf8').split('els.form.addEventListener("submit"')[0],c);
const run=s=>vm.runInContext(s,c),plain=v=>JSON.parse(JSON.stringify(v));
assert.equal(run('validateFullBackup(createFullBackup()).deposits'),0);
run(`owners.push({id:'family',name:'家族,テスト'});selectedOwnerId='self';
state.deposits=[normalizeDeposit({id:'d1',termMonths:11,ownerId:'family',bankName:'銀行\\nA',productName:'ドル定期',currency:'USD',principal:1000,annualRate:4,startDate:'2026-01-01',maturityDate:'2026-12-01',initialFxRate:140,fxRate:150,conversionFxRate:155,interestReceiptFxRate:152,memo:'追加項目も保存'})];
ownerSettings={self:{surplusFunds:{amount:10000,annualRate:1.5},fxHedge:{settledProfit:10,unsettledProfit:-20}},family:{surplusFunds:{amount:20000,annualRate:2}}};
fxLedger={version:1,companies:[{id:'fx1',name:'FX会社'}],byOwner:{self:{realized:{'2026-11':{fx1:-1200},'2027-01':{fx1:100}},marginSimulator:{positionUsd:10000,equityYen:300000,currentRate:162,shockRate:175,marginPercent:4,closeoutPercent:100},principalUsd:80000,legacyRealized:300,unrealized:-400,updatedAt:'2026-11-29'},family:{realized:{'2026-11':{fx1:500}},legacyRealized:0,unrealized:20,updatedAt:''}}};
savingsLedger={version:1,banks:[{id:'bank1',name:'普通銀行'}],byOwner:{family:{interest:{'2026-10':{bank1:123},'2027-02':{bank1:456}}}}};
profitYear=2027;yieldCurrency='USD';selectedProfitKeys=new Set(['interest','fxRealized']);
backup=createFullBackup();`);
assert.deepEqual(plain(run('validateFullBackup(backup)')),{owners:2,deposits:1,companies:1,banks:1});
assert(!run('JSON.stringify(backup)').includes('unrelated-app'));
const original=plain(run('backup'));
run('restoreFullBackup(backup)');
assert.equal(storage.get('unrelated-app'),'do not export');
run(`owners=loadOwners();state.deposits=loadDeposits();ownerSettings=loadOwnerSettings();fxLedger=loadFxLedger();savingsLedger=loadSavingsLedger();selectedOwnerId='all'`);
assert.equal(run("fxCellValue('2026-11','fx1')"),-700);
assert.equal(run("fxOwnerData('self').principalUsd"),80000);assert.equal(run("fxOwnerData('self').marginSimulator.equityYen"),300000);
assert.equal(run("savingsMonthValue('2027-02')"),456);
assert.equal(run('state.deposits[0].memo'),'追加項目も保存');assert.equal(run('state.deposits[0].termMonths'),11);
assert.equal(run('scopedSettings("surplusFunds").amount'),30000);
const saved=new Map(storage);
for(const mutate of [b=>b.version=999,b=>delete b.storage['term-deposit-fx-ledger-v1'],b=>b.storage['unrelated-app']='x',b=>b.storage['term-deposit-dashboard-v1']='[{}]',b=>b.storage['term-deposit-savings-ledger-v1']='{}',b=>b.storage['term-deposit-owners-v1']='[]',b=>b.storage['term-deposit-fx-ledger-v1']=JSON.stringify({version:1,companies:[],byOwner:{self:{realized:{'2026-11':{unknown:1}},legacyRealized:0,unrealized:0,updatedAt:''}}})]){
 const bad=structuredClone(original);mutate(bad);c.bad=bad;assert.throws(()=>run('restoreFullBackup(bad)'));assert.deepEqual(storage,saved);
}
// Partial storage writes are rolled back; unrelated same-origin data survives.
run('backup.storage[STORAGE_KEY]="[]"');failOnce=true;
assert.throws(()=>run('restoreFullBackup(backup)'));assert.deepEqual(storage,saved);
// Optional legacy keys absent in the backup remove stale legacy data on restore.
run('backup.storage[STORAGE_KEY]=JSON.stringify(state.deposits)');storage.set('term-deposit-surplus-v1','{"amount":999,"annualRate":99}');run('restoreFullBackup(backup)');assert(!storage.has('term-deposit-surplus-v1'));
console.log('PASS: all-owner/all-year full backup, migrated defaults, financial fields and preferences, round-trip restoration, unrelated storage exclusion, invalid/version/reference rejection, quota rollback and legacy removal');
