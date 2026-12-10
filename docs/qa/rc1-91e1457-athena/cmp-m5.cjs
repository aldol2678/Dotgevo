const fs=require('fs');
const a=JSON.parse(fs.readFileSync(process.argv[2],'utf8')),b=JSON.parse(fs.readFileSync(process.argv[3],'utf8'));
const eq=(x,y)=>JSON.stringify(x)===JSON.stringify(y);
console.log('trainBase rows equal (flag off):', eq(a.trainBase,b.trainBase));
console.log('holdout.base rows equal (flag off):', eq(a.holdout.base,b.holdout.base));
const row=s=>`full ${s.full.wins}/30 vp ${s.viewport.wins}/30 combo ${s.full.runsWithCombo} hits ${s.full.meanHits} blocks ${s.full.uses.wallBlock}/${s.viewport.uses.wallBlock}`;
console.log('base   rerun:', row(a.summaries.trainBase), '| committed:', row(b.summaries.trainBase));
for (let i=0;i<a.summaries.train.length;i++) console.log(a.summaries.train[i].config[0].padEnd(9), 'rerun:', row(a.summaries.train[i]), '| committed:', row(b.summaries.train[i]), eq(a.train[i].rows,b.train[i].rows)?'ROWS SAME':'ROWS DIFFER');
console.log('selected rerun', a.summaries.selected, 'committed', b.summaries.selected);
for (const k of ['base','m4','selected']) console.log('holdout', k.padEnd(8), 'rerun:', row(a.summaries.holdout[k]), '| committed:', row(b.summaries.holdout[k]));
// which rows differ
let n=0; for (let i=0;i<a.train.length;i++) for (const mode of ['full','viewport']) a.train[i].rows[mode].forEach((r,j)=>{ if(!eq(r,b.train[i].rows[mode][j])) n++; });
console.log('differing edit-arm training rows:', n, 'of', a.train.length*60);
