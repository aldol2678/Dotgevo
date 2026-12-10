const fs=require('fs'); const rd=f=>JSON.parse(fs.readFileSync(f,'utf8'));
const committed=rd(process.argv[2]);
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
for (const f of process.argv.slice(3)) {
  const [file, arm] = f.split(':'); const mine=rd(file);
  for (const mode of ['full','viewport']) {
    const same=mine[mode].filter((r,i)=>eq(r,committed[mode][i][arm])).length;
    console.log(file.split('/').pop().padEnd(28), arm, mode.padEnd(8), 'wins', mine[mode].filter(r=>r.won).length, '| rows identical to committed', same+'/60');
  }
}
