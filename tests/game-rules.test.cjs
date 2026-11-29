const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

const app=fs.readFileSync(__dirname+'/../app.js','utf8');
function extract(name){
 const key='function '+name+'(',at=app.indexOf(key);
 assert.ok(at>=0,'Missing '+name);
 const start=app.slice(at-6,at)==='async '?at-6:at;
 const rest=app.slice(start),end=rest.search(/\n(?:async )?function [A-Za-z_$]/);
 return end<0?rest:rest.slice(0,end);
}
function context(){
 const ctx={
  state:{players:['Anna','Bruno','Carla'],rounds:[{contract:1}],contracts:Array.from({length:16},(_,i)=>i+1),firstChooser:0},
  contracts:Array.from({length:16},(_,i)=>[i+1,'Mano '+(i+1),'Descrizione']),
  collabSession:{code:'ABC',playerToken:'PLAYER',playerIndex:0},
  shareAccess:{code:'ABC',ownerToken:'OWNER'},sharedCode:'ABC',
  collabRoom:{current_round:{contract:16}},
  collabDraft:{points:'17',infractions:0,discardTakes:0,winner:false,didNotOpen:false},
  t:s=>s,lt:it=>it,esc:s=>String(s),toast:()=>{},
  refreshSharedGame:async()=>{},document:{querySelector:()=>({value:'17'})},
  totalRounds:()=>16,activeContracts:()=>Array.from({length:16},(_,i)=>i+1),
  fixedContractSequence:()=>false,chooserIndex:()=>1,cutterIndex:()=>2,
  ShareService:{chooseContract:async()=>true,submitScore:async()=>true},
  savedRoundEdit:null,
 };
 vm.createContext(ctx);
 for(const name of ['roundMultiplier','roundWinnerIndex','roundWinnerLabel','roundMultiplierLabel','noOpenForContract','canChooseSharedContract','collabContractView','chooseSharedContract','saveRound','submitSharedScore','scoreEntryMultiplier','scoreView','editSavedRound','cancelSavedRoundEdit','saveSavedRoundEdit'])vm.runInContext(extract(name),ctx);
 return ctx;
}
function savedEditor(){
 const c=context();let writes=0;
 const game={createdAt:'fixture',players:['Anna','Bruno','Carla'],contracts:[1,2,16],rounds:[{contract:1,winner:0,cutter:1,cutJokers:2,scoreMultiplier:1,results:[{winner:true,points:0,total:0},{winner:false,points:12,total:12},{winner:false,points:123,total:123}]}]};
 c.state=JSON.parse(JSON.stringify(game));c.draft={contract:7,scores:{2:'9'},winner:null};
 c.canEditSavedRounds=()=>true;c.stableJson=JSON.stringify;c.closeModal=()=>{};c.render=()=>{};c.alignGameTop=()=>{};c.winnerWord=()=> 'Vincitore';
 c.messages=[];c.toast=x=>c.messages.push(x);c.ShareService.read=async()=>({state:JSON.parse(JSON.stringify(game))});
 c.ShareService.editSavedRound=async(_access,index,_expected,payload)=>{
  writes++;c.payload=payload;
  const round=game.rounds[index];round.winner=payload.winnerIndex;round.cutter=payload.cutter;round.cutJokers=payload.cutJokers;
  round.results=payload.results.map((r,i)=>({...r,winner:i===payload.winnerIndex,total:r.points*round.scoreMultiplier+r.infractions*50}));
  return {ok:true,results:round.results,round};
 };
 return {c,game,writes:()=>writes};
}
test('Correzione riusa scoreView con i normali pulsanti vincitore e punti, senza finestra separata',async()=>{
 const {c}=savedEditor();await c.editSavedRound(0);
 const html=c.scoreView();assert.match(html,/Modifica mano 1/);assert.match(html,/data-winner="1"/);assert.match(html,/data-score="1"/);
 assert.doesNotMatch(html,/data-edit-points|vincitore non può|change-contract/);
 assert.equal(c.draft.scores[0],undefined);assert.equal(c.draft.scores[1],12);assert.equal(c.draft.winner,0);
});
test('Cambiare vincitore richiede i punti del precedente: niente zero dedotto',async()=>{
 const {c,writes}=savedEditor();await c.editSavedRound(0);c.draft.winner=1;
 await c.saveSavedRoundEdit();assert.equal(writes(),0);assert.ok(c.savedRoundEdit);assert.match(c.messages.at(-1),/Inserisci punti/);
});
test('Nuovo vincitore unico, punteggi ricalcolati e bozza della mano corrente ripristinata',async()=>{
 const {c,game,writes}=savedEditor();const previous=c.draft;await c.editSavedRound(0);c.draft.winner=1;c.draft.scores[0]='25';c.draft.infractions[0]=1;
 await c.saveSavedRoundEdit();assert.equal(writes(),1);assert.equal(c.payload.winnerIndex,1);assert.equal(c.payload.results[1].points,0);
 assert.equal(game.rounds[0].winner,1);assert.equal(game.rounds[0].results.filter(x=>x.winner).length,1);assert.equal(game.rounds[0].results[0].total,75);
 assert.equal(c.savedRoundEdit,null);assert.equal(c.draft,previous);
});
test('Annulla lascia invariato il cloud e restituisce integralmente la bozza precedente',async()=>{
 const {c,game,writes}=savedEditor(),before=JSON.stringify(game),previous=c.draft;
 await c.editSavedRound(0);c.draft.winner=2;c.draft.scores[0]='40';c.cancelSavedRoundEdit();
 assert.equal(writes(),0);assert.equal(JSON.stringify(game),before);assert.equal(c.draft,previous);assert.equal(c.savedRoundEdit,null);
});
test('Conflitto o vincitore mancante non chiudono la correzione e non perdono i valori',async()=>{
 const {c,writes}=savedEditor();await c.editSavedRound(0);c.draft.winner=null;await c.saveSavedRoundEdit();assert.equal(writes(),0);
 c.draft.winner=1;c.draft.scores[0]='22';c.ShareService.editSavedRound=async()=>({ok:false,reason:'round_changed'});
 await c.saveSavedRoundEdit();assert.ok(c.savedRoundEdit);assert.equal(c.draft.scores[0],'22');assert.equal(c.savedRoundEdit.saving,false);
 assert.match(c.messages.at(-1),/altro telefono/);
});
test('Editor conserva il moltiplicatore registrato senza raddoppiare le vecchie compensazioni',async()=>{
 const {c,game}=savedEditor();game.rounds[0].contract=15;game.rounds[0].jokerClose=true;game.rounds[0].scoreMultiplier=2;
 await c.editSavedRound(0);assert.equal(c.scoreEntryMultiplier(),2);
});
test('Bitiş: perdente automaticamente non aperto, vincitore no',()=>{
 const c=context();
 assert.equal(c.noOpenForContract(16,false,false),true);
 assert.equal(c.noOpenForContract(16,false,undefined),true);
 assert.equal(c.noOpenForContract(16,true,true),false);
 assert.equal(c.noOpenForContract(16,null,undefined),undefined);
 assert.equal(c.noOpenForContract(2,true,undefined),undefined);
 assert.equal(c.noOpenForContract(2,false,undefined),undefined);
 assert.equal(c.noOpenForContract(2,false,true),true);
 assert.equal(c.noOpenForContract(2,false,false),false);
});
test('Coppie e Jolly: quattro combinazioni, penalità escluse e previsione uguale al salvataggio',()=>{
 for(const contract of [1,15])for(const jokerClose of [false,true]){
  const c=context(),expected=(contract===15?2:1)*(jokerClose?2:1);
  c.state.rounds=[];c.draft={contract,jokerClose,winner:0,scores:{1:'47',2:'30'},infractions:{1:1},discardTakes:{},didNotOpen:{}};
  c.persist=()=>{};c.resetDraft=()=>{};c.render=()=>{};c.alignGameTop=()=>{};c.evFreeChoice=()=>false;
  vm.runInContext(extract('totals'),c);
  const preview=c.totals(true).find(x=>x.i===1).round;
  c.saveRound();const round=c.state.rounds[0];
  assert.equal(round.scoreMultiplier,expected);
  assert.equal(round.results[1].total,47*expected+50);
  assert.equal(round.results[1].total,preview);
  assert.equal(round.results[0].total,0);
 }
});
test('Vincitore esplicito da risultato o indice; mai dedotto dal punteggio zero',()=>{
 const c=context();
 assert.equal(c.roundWinnerIndex({winner:1,results:[{total:0},{total:0}]}),1);
 assert.equal(c.roundWinnerIndex({results:[{winner:true},{total:0}]}),0);
 assert.equal(c.roundWinnerIndex({results:[{total:0},{total:30}]}),null);
 assert.equal(c.roundWinnerIndex({results:[{winner:true},{winner:true}]}),null);
 assert.match(c.roundWinnerLabel({winner:1,results:[{},{}]},['Anna','Bruno']),/🏆 Bruno/);
});
test('Cronologia: nomi reali e vincitore visibile, anche con solo indice storico',()=>{
 const c=context();c.state.rounds=[{contract:1,winner:1,results:[{total:0},{total:0},{total:20}]}];
 c.canEditSavedRounds=()=>false;c.tip=()=>'';c.winnerWord=()=> 'Vincitore';c.undoButton=()=>'';
 vm.runInContext(extract('historyView'),c);
 const html=c.historyView();assert.match(html,/🏆 Bruno/);
 assert.equal((html.match(/winner-mark/g)||[]).length,1);
 assert.doesNotMatch(html,/player-short|<b>G[1-5]<\/b>/);
});
test('Mani mancanti visibili fuori turno, disabilitate per gli altri',()=>{
 const c=context(),html=c.collabContractView();
 assert.match(html,/Da giocare/);assert.match(html,/Giocata/);
 assert.match(html,/data-collab-contract="2" disabled/);
 assert.match(html,/data-collab-contract="16" disabled/);
 assert.equal(c.canChooseSharedContract(),false);
 c.collabSession.playerIndex=1;
 assert.equal(c.canChooseSharedContract(),true);
 assert.doesNotMatch(c.collabContractView(),/data-collab-contract="2" disabled/);
});
test('Anche il proprietario deve essere il giocatore di turno e usare il token di gioco',async()=>{
 const c=context();let calls=0;
 c.ShareService.chooseContract=async()=>{calls++;return true;};
 c.ShareService.chooseContractAsOwner=()=>{throw Error('Owner bypass forbidden');};
 await c.chooseSharedContract(2);assert.equal(calls,0);
 c.collabSession.playerIndex=1;await c.chooseSharedContract(2);assert.equal(calls,1);
});
test('Salvataggio locale della mano 16 normalizza i flag e lascia i punti invariati',()=>{
 const c=context();
 c.state.rounds=[];c.draft={contract:16,winner:0,scores:{1:'20',2:'30'},infractions:{},discardTakes:{},didNotOpen:{}};
 c.persist=()=>{};c.resetDraft=()=>{};c.render=()=>{};c.alignGameTop=()=>{};c.evFreeChoice=()=>false;
 c.saveRound();
 assert.deepEqual(c.state.rounds[0].results.map(r=>r.didNotOpen),[false,true,true]);
 assert.deepEqual(c.state.rounds[0].results.map(r=>r.total),[0,20,30]);
});
test('Invio condiviso Bitiş porta al cloud il flag automatico',async()=>{
 const c=context();let passed=null;
 c.ShareService.submitScore=async(...args)=>{passed=args;return true;};
 await c.submitSharedScore();assert.equal(passed[5],true);
 c.collabRoom.current_round.contract=2;c.collabDraft.didNotOpen=false;
 await c.submitSharedScore();assert.equal(passed[5],false);
});
test('Statistiche: Bitiş storico inferito, aperture sconosciute delle altre mani non alterate',()=>{
 const src=fs.readFileSync(__dirname+'/../analytics.js','utf8'),ctx={window:{}};
 vm.runInNewContext(src,ctx);const a=ctx.window.AmerikanoAnalytics;
 const games=[{id:'g',players:['Anna','Bruno'],startedAt:'2026-11-15T11:00:00Z',rounds:[
  {contract:2,winner:0,results:[{total:0},{total:10}]},
  {contract:16,winner:1,results:[{total:25,didNotOpen:false},{total:0,didNotOpen:true}]}
 ]}];
 const people=a.analyze(games).players,anna=people.find(p=>p.name==='Anna'),bruno=people.find(p=>p.name==='Bruno');
 assert.equal(anna.openingKnown,1);assert.equal(anna.notOpened,1);
 assert.equal(bruno.openingKnown,1);assert.equal(bruno.notOpened,0);
});

test('PWA: asset aggiornati e cache offline della nuova versione',()=>{
 const html=fs.readFileSync(__dirname+'/../index.html','utf8');
 const sw=fs.readFileSync(__dirname+'/../sw.js','utf8');
 for(const file of ['styles.css','analytics.js','app.js'])assert.ok(html.includes('./'+file+'?v=20261129-edit-winner-v1'),file);
 assert.match(sw,/offline-network-first-v9/);
});
test('Bitiş sul pannello amministratore: un punto senza selezionare vincitore marca non aperto',async()=>{
 const c=context(),args=[];
 c.ownerCanEdit=()=>true;
 c.ownerBoardDrafts={1:{points:'1',infractions:0,discardTakes:0,winner:false,didNotOpen:false}};
 c.ownerBoardRound='ABC:16';
 c.collabRoom.current_round.roundNo=16;
 c.ShareService.submitScoreAsOwner=async(...p)=>{args.push(p);return true;};
 vm.runInContext(extract('saveOwnerBoardRow'),c);
 assert.equal(await c.saveOwnerBoardRow(1),true);
 assert.equal(args[0][2],1);
 assert.equal(args[0][6],true);
});
