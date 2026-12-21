// Gestione operativa Ortofrutta: nessuna scrittura su turni, produzione o assenze ufficiali.
let OPS_OF=null,OPS_OF_RICHIESTA=0;
let OPS_OF_CONSIGLI=null,OPS_OF_CONSIGLI_REQ=0,OPS_OF_MANSIONE=15;
const OPS_OF_STATI={presente:'Presente',non_presentato:'Non presentato',malattia:'Malattia',assente:'Assente',parziale:'Disponibilità parziale'};
function opsEscape(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function opsOggi(){const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
function opsOreFascia(r){if(!r.inizio||!r.fine)return 0;const a=orarioAMinuti(r.inizio),b=orarioAMinuti(r.fine);return a==null||b==null||a===b?0:((b-a+1440)%1440)/60;}
function opsChiaveAttivita(r){return r.id_attivita!=null?'a:'+r.id_attivita:r.id_catalogo_programmazione?'c:'+r.id_catalogo_programmazione:'a:altro';}
function opsNomePersonaOF(r){return (typeof nomeVisualizzatoRigaAppalto==='function'?nomeVisualizzatoRigaAppalto(r):r.nome)||'Nominativo da verificare';}
function opsPersone(fonte){
  const m=new Map();
  for(const r of fonte.righe||[]){const k=r.id_dipendente!=null?'id:'+r.id_dipendente:'nome:'+r.nome;if(!m.has(k))m.set(k,{chiave:k,nome:opsNomePersonaOF(r),attivita:new Map()});const p=m.get(k),ak=opsChiaveAttivita(r);if(!p.attivita.has(ak))p.attivita.set(ak,{chiave:ak,id:r.id_attivita,nome:r.attivita||'Attività da verificare',ore:0});p.attivita.get(ak).ore+=opsOreFascia(r);}
  for(const r of fonte.rinforzi||[]){
    const k='id:'+r.id_dipendente,ak=opsChiaveAttivita(r);
    if(!m.has(k))m.set(k,{chiave:k,nome:opsNomePersonaOF(r),rinforzo:true,attivita:new Map([[ak,{chiave:ak,id:r.id_attivita,nome:r.attivita,ore:r.ore}]])});
  }
  return [...m.values()].sort((a,b)=>a.nome.localeCompare(b.nome,'it'));
}
function opsDisponibilitaDefault(fonte,p){return{stato:fonte.assenze?.[p.chiave]?'assente':'presente',ore:{}};}
function calcolaGestioneGiornataOF(fonte,disponibilita,colli){
  const persone=opsPersone(fonte),attivita=new Map(),errori=[];
  const v=Number(fonte.obiettivoVent),target=Number(fonte.obiettivoReparto),q=colli==null?null:Number(colli),teoriche=q!=null&&v>0?q/v:null;
  const cfg=fonte.config||{},extra=cfg.ortofrutta||{},n=x=>x==null||x===''?null:Number(x);
  const budget=new Map([[15,teoriche],[14,n(cfg.ricevimento?.[fonte.giorno])],[16,teoriche==null||fonte.percLeg==null?null:teoriche*Number(fonte.percLeg)/100],[Number(fonte.idNavetta),teoriche==null||fonte.percNav==null?null:teoriche*Number(fonte.percNav)/100],[19,teoriche==null||n(extra.percentualePulizie)==null?null:teoriche*n(extra.percentualePulizie)/100],[21,n(extra.oreAllestimento)],[31,n(extra.oreGestione)]]);
  const nomi=[[15,'Ventilazione'],[14,'Ricevimento'],[16,'Legaggio'],[Number(fonte.idNavetta),'Navetta'],[19,'Pulizie'],[21,'Allestimento sala'],[31,'Coordinamento / gestione reparto'],[18,'Formazione']];
  nomi.filter(([id])=>id>0).forEach(([id,nome])=>attivita.set('a:'+id,{chiave:'a:'+id,id,nome,programmate:0,disponibili:0,budget:budget.get(id)??null}));
  let mancanti=0;
  for(const p of persone){const disp=disponibilita[p.chiave]||opsDisponibilitaDefault(fonte,p),stato=disp.stato||'presente';if(!Object.hasOwn(OPS_OF_STATI,stato))errori.push('Stato non valido per '+p.nome);if(stato!=='presente')mancanti++;
    for(const a of p.attivita.values()){
      if(!attivita.has(a.chiave))attivita.set(a.chiave,{chiave:a.chiave,id:a.id,nome:a.nome,programmate:0,disponibili:0,budget:null});
      let ore=a.ore;
      if(['assente','malattia','non_presentato'].includes(stato))ore=0;
      if(stato==='parziale'){const raw=disp.ore?.[a.chiave];ore=raw==null||raw===''?a.ore:Number(raw);if(!Number.isFinite(ore)||ore<0||ore>a.ore){errori.push('Ore disponibili non valide per '+p.nome+' · '+a.nome);ore=a.ore;}}
      const tot=attivita.get(a.chiave);if(p.rinforzo)tot.aggiunte=(tot.aggiunte||0)+ore;else tot.programmate+=a.ore;tot.disponibili+=ore;
    }
    if(!p.rinforzo&&['presente','parziale'].includes(stato)){
      for(const a of disp.extraOF||[]){
        if(!Number.isFinite(a.ore)||a.ore<=0){errori.push('Controlla le ore aggiunte per '+p.nome);continue;}
        if(!attivita.has(a.chiave))attivita.set(a.chiave,{chiave:a.chiave,id:a.id,nome:a.nome,programmate:0,disponibili:0,budget:null});
        const tot=attivita.get(a.chiave);
        tot.aggiunte=(tot.aggiunte||0)+a.ore;tot.disponibili+=a.ore;
      }
    }
  }
  const righe=[...attivita.values()].map(a=>({...a,assenti:a.programmate+(a.aggiunte||0)-a.disponibili,delta:a.budget==null?null:a.disponibili-a.budget}));
  const escl=!!extra.escludiFormazione,operative=righe.filter(a=>!(escl&&a.id===18)),oreTotali=righe.reduce((t,a)=>t+a.disponibili,0),oreOperative=operative.reduce((t,a)=>t+a.disponibili,0),massimo=q!=null&&target>0?q/target:null;
  const budgetIncompleti=operative.filter(a=>a.budget==null&&(a.programmate>0||a.disponibili>0)),sommaBudget=operative.reduce((t,a)=>t+(a.budget??a.disponibili),0);
  return{righe,persone,mancanti,errori,oreTotali,oreOperative,massimo,prod:q!=null&&oreOperative>0?q/oreOperative:null,ridurre:massimo==null?null:Math.max(0,oreOperative-massimo),margine:massimo==null?null:Math.max(0,massimo-oreOperative),sommaBudget,budgetIncompleti,esuberoBudget:massimo==null?null:Math.max(0,sommaBudget-massimo),formazioneEsclusa:escl};
}
async function renderGestioneGiornataOF(){
  const data=OPS_OF?.data||opsOggi();
  document.getElementById('mc').innerHTML=`<div class="card"><div class="ct">Gestione giornata Ortofrutta</div><p>Colli e disponibilità del personale per il ciclo di lavoro della data scelta, compresa la continuazione dopo mezzanotte.</p><div class="brow"><label>Giornata <input type="date" id="ops-data" value="${data}" onchange="cambiaDataGestioneOF(this.value)"></label><button class="btn bo" onclick="caricaGestioneGiornataOF(document.getElementById('ops-data').value)">Ricarica giornata salvata</button></div></div><div id="ops-content"></div>`;
  await caricaGestioneGiornataOF(data);
}
async function cambiaDataGestioneOF(data){if(OPS_OF?.dirty&&!confirm('Cambiare giornata senza salvare le modifiche operative?')){document.getElementById('ops-data').value=OPS_OF.data;return;}await caricaGestioneGiornataOF(data,true);}
async function opsLeggiFonte(data){
  const settimana=lunediSettimana(data),giorno=Math.round((new Date(data+'T12:00:00')-new Date(settimana+'T12:00:00'))/86400000);
  const [testata,turni,prev,ob,quote,reparto]=await Promise.all([
    sb.from('SettimaneCassano').select('Configurazione,AggiornatoIl').eq('Lunedi',settimana).eq('ID_Magazzino',1).maybeSingle(),
    sb.from('TurniCassanoPianificati').select('UID,ID_Dipendente,NomeOrigine,ID_Reparto,ID_Attivita,ID_CatalogoProgrammazione,AttivitaOrigine,RepartoOrigine,OraInizio,OraFine,Tipo,GiornoIndice',{count:'exact'}).eq('Settimana',settimana).eq('GiornoIndice',giorno).eq('ID_Reparto',2).order('UID').limit(1000),
    sb.from('PrevisioneColliOrtofrutta').select('ColliPrevisti').eq('Data',data).maybeSingle(),
    sb.from('ObiettiviAttivitaOrtofrutta').select('ObiettivoColliOra').eq('ID_Attivita',15).maybeSingle(),
    sb.from('ParametriOrtofrutta').select('PercentualeLegaggio,PercentualeNavetta').eq('ID',1).maybeSingle(),
    sb.from('ObiettiviReparto').select('ObiettivoColliOra').eq('ID_Magazzino',1).eq('ID_Reparto',2).maybeSingle()
  ]);
  for(const r of [testata,turni,prev,ob,quote,reparto])if(r.error)throw new Error(r.error.message);
  if(!testata.data)throw new Error('Nessuna settimana salvata per questa data. Prepara e salva il programma prima di aprire la gestione giornata.');
  if(turni.data.length!==(turni.count??turni.data.length))throw new Error('Programmazione incompleta: impossibile elaborare tutte le fasce.');
  if(!testata.data.Configurazione)throw new Error('Configurazione della settimana non disponibile.');
  const ids=[...new Set(turni.data.map(t=>t.ID_Dipendente).filter(x=>x!=null))];
  const ass=ids.length?await sb.from('Assenze').select('ID_Dipendente,TipoAssenza').eq('Data',data).in('ID_Dipendente',ids):{data:[]};if(ass.error)throw new Error(ass.error.message);
  const attivi=new Set(DIPENDENTI.map(d=>String(d.ID_Dipendente))),inizioCorrente=lunediSettimana(opsOggi());
  const righe=turni.data.filter(t=>!['riposo','non_programmato'].includes(t.Tipo)&&t.OraInizio&&t.OraFine&&(settimana<inizioCorrente||t.ID_Dipendente==null||attivi.has(String(t.ID_Dipendente)))).map(t=>({uid:t.UID,id_dipendente:t.ID_Dipendente,nome:opsNomePersonaOF({id_dipendente:t.ID_Dipendente,nome:t.NomeOrigine}),id_reparto:2,id_attivita:t.ID_Attivita,id_catalogo_programmazione:t.ID_CatalogoProgrammazione,attivita:t.AttivitaOrigine,reparto:t.RepartoOrigine,inizio:t.OraInizio.slice(0,5),fine:t.OraFine.slice(0,5),tipo:t.Tipo,giorno}));
  return{settimana,giorno,righe,config:structuredClone(testata.data.Configurazione),obiettivoVent:ob.data?.ObiettivoColliOra??null,obiettivoReparto:reparto.data?.ObiettivoColliOra??null,percLeg:quote.data?.PercentualeLegaggio??null,percNav:quote.data?.PercentualeNavetta??null,idNavetta:ID_ATTIVITA_NAVETTA,colliPrevisti:prev.data?.ColliPrevisti??null,programmaAggiornatoIl:testata.data.AggiornatoIl,catturataIl:new Date().toISOString(),assenze:Object.fromEntries((ass.data||[]).map(a=>['id:'+a.ID_Dipendente,a.TipoAssenza||'Assenza registrata']))};
}
async function caricaGestioneGiornataOF(data,confermato=false){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(data||''))return;
  if(!confermato&&OPS_OF?.dirty&&!confirm('Ricaricare senza salvare le modifiche operative?'))return;
  const richiesta=++OPS_OF_RICHIESTA,cont=document.getElementById('ops-content');if(!cont)return;cont.innerHTML='<div class="loading">Caricamento giornata…</div>';
  try{
    const r=await sb.from('GestioneGiornataOrtofrutta').select('*').eq('Data',data).maybeSingle();if(r.error)throw new Error(r.error.message);
    const fonte=r.data?.Fonte||await opsLeggiFonte(data);
    if(richiesta!==OPS_OF_RICHIESTA||CASSANO_TAB_ATTIVA!=='giornata')return;
    OPS_OF={data,fonte,colli:r.data?.ColliConfermati??null,disponibilita:r.data?.Disponibilita||{},note:r.data?.Note||'',versione:r.data?.Versione??null,aggiornato:r.data?.AggiornatoIl||null,dirty:false};
    if(document.getElementById('ops-data'))document.getElementById('ops-data').value=data;
    disegnaGestioneGiornataOF();
  }catch(e){if(richiesta===OPS_OF_RICHIESTA&&CASSANO_TAB_ATTIVA==='giornata'){OPS_OF=null;cont.innerHTML='<div class="alert aerr">'+opsEscape(e.message)+'</div>';}}
}
function disegnaGestioneGiornataOF(){
  const cont=document.getElementById('ops-content');if(!cont||!OPS_OF)return;
  const o=OPS_OF,f=o.fonte,persone=opsPersone(f);
  cont.innerHTML=`<div class="card"><div class="ct">1. Carico di lavoro</div><p>Previsione salvata: <b>${f.colliPrevisti==null?'non presente':Number(f.colliPrevisti).toLocaleString('it-IT')+' colli'}</b></p><label>Colli confermati da lavorare <input type="number" min="0" step="1" id="ops-colli" value="${o.colli??''}" placeholder="Usa la previsione se non aggiornati" oninput="aggiornaColliGestioneOF(this.value)"></label><p class="cfg-note">È il volume del ciclo programmato, non il totale di produzione 00–24. Il valore resta soltanto in questa sezione.</p></div>
  <div class="card"><div class="ct">2. Disponibilità del personale</div><p>Segna chi manca. Per disponibilità parziale indica le ore rimaste in ogni mansione, senza scegliere ancora le fasce orarie.</p><div class="brow"><label for="ops-cerca-persona">Cerca persona</label><input id="ops-cerca-persona" type="search" placeholder="Nome o cognome…" value="${opsEscape(o.filtroPersona||'')}" oninput="filtraPersoneGestioneOF(this.value)"><button class="btn bo" type="button" onclick="azzeraFiltroPersoneOF()">Mostra tutti</button><button type="button" class="btn bp" onclick="opsApriRinforzo()">+ Aggiungi persona</button><span id="ops-esito-filtro" role="status" aria-live="polite"></span></div><div class="tw"><table><thead><tr><th>Persona</th><th>Mansioni Ortofrutta</th><th>Disponibilità</th><th>Ore rimaste per mansione</th></tr></thead><tbody>${persone.map((p,i)=>{const d=o.disponibilita[p.chiave]||opsDisponibilitaDefault(f,p);return `<tr data-ops-persona="${opsEscape(p.nome)}"><td><b>${opsEscape(p.nome)}</b>${p.rinforzo?`<br><small>Rinforzo · ID ${opsEscape(p.chiave.slice(3))}</small><br><button class="btn bo bsm" onclick="opsApriRinforzo(${i})">Modifica</button> <button class="btn bo bsm" onclick="opsTogliRinforzo(${i})">Rimuovi</button>`:opsRiepilogoExtraOF(p,d,i)}${f.assenze?.[p.chiave]?'<br><small>Assenza già registrata in Nexus</small>':''}</td><td>${[...p.attivita.values()].map(a=>opsEscape(a.nome)+' · '+a.ore.toFixed(2)+' h').join('<br>')}</td><td><select aria-label="Disponibilità ${opsEscape(p.nome)}" onchange="aggiornaPersonaGestioneOF(${i},this.value)">${Object.entries(OPS_OF_STATI).map(([v,n])=>`<option value="${v}" ${v===d.stato?'selected':''}>${n}</option>`).join('')}</select></td><td>${d.stato==='parziale'?[...p.attivita.values()].map((a,j)=>`<label style="display:block">${opsEscape(a.nome)} <input aria-label="Ore disponibili ${opsEscape(p.nome+' '+a.nome)}" type="number" min="0" max="${a.ore}" step="0.25" style="width:90px" value="${d.ore?.[a.chiave]??a.ore}" oninput="aggiornaOrePersonaGestioneOF(${i},${j},this.value)"> / ${a.ore.toFixed(2)} h</label>`).join(''):['assente','malattia','non_presentato'].includes(d.stato)?'0 h':'Tutte le ore indicate'}</td></tr>`;}).join('')||'<tr><td colspan="4">Nessun turno Ortofrutta nella giornata selezionata.</td></tr>'}</tbody></table></div></div>
  <div id="ops-risultato"></div><div id="ops-consigli"></div><div class="card"><div class="ct">Note e salvataggio</div><label>Note operative <textarea id="ops-note" maxlength="2000" rows="3" style="width:100%" oninput="OPS_OF.note=this.value;OPS_OF.dirty=true;aggiornaStatoSalvataggioOF()">${opsEscape(o.note)}</textarea></label><div class="brow"><button id="ops-salva" class="btn bp" onclick="salvaGestioneGiornataOF()">Salva situazione giornata</button><button class="btn bo" onclick="aggiornaFonteGestioneOF()">Aggiorna riferimento dal programma</button><span id="ops-stato" aria-live="polite"></span></div><p class="cfg-note">Il salvataggio riguarda solo questa valutazione. Non modifica turni, colli di produzione o assenze ufficiali. Riferimento catturato: ${opsEscape(new Date(f.catturataIl).toLocaleString('it-IT'))}.</p></div>`;
  filtraPersoneGestioneOF(o.filtroPersona||'');
  aggiornaRisultatoGestioneOF();
}
function aggiornaColliGestioneOF(v){OPS_OF.colli=v===''?null:Number(v);OPS_OF.dirty=true;aggiornaRisultatoGestioneOF();}
function aggiornaPersonaGestioneOF(i,stato){if(!Object.hasOwn(OPS_OF_STATI,stato))return;const p=opsPersone(OPS_OF.fonte)[i];OPS_OF.disponibilita[p.chiave]={...(OPS_OF.disponibilita[p.chiave]||{ore:{}}),stato};OPS_OF.dirty=true;disegnaGestioneGiornataOF();}
function aggiornaOrePersonaGestioneOF(i,j,v){const p=opsPersone(OPS_OF.fonte)[i],a=[...p.attivita.values()][j],d=OPS_OF.disponibilita[p.chiave];d.ore={...(d.ore||{}),[a.chiave]:v};OPS_OF.dirty=true;aggiornaRisultatoGestioneOF();}
function aggiornaStatoSalvataggioOF(){const el=document.getElementById('ops-stato');if(el&&OPS_OF)el.textContent=OPS_OF.dirty?'Modifiche da salvare':OPS_OF.aggiornato?'Salvato il '+new Date(OPS_OF.aggiornato).toLocaleString('it-IT'):'Nuova valutazione, non salvata';}
function aggiornaRisultatoGestioneOF(){
  if(!OPS_OF)return;const o=OPS_OF,f=o.fonte,q=o.colli??f.colliPrevisti,r=calcolaGestioneGiornataOF(f,o.disponibilita,q),h=n=>n==null?'—':Number(n).toFixed(2)+' h';
  const colliValidi=o.colli==null||Number.isInteger(o.colli)&&o.colli>=0;if(!colliValidi)r.errori.push('Inserisci un numero intero di colli maggiore o uguale a zero.');
  const avvisi=[];if(o.colli==null)avvisi.push(q==null?'Mancano sia i colli confermati sia la previsione: il budget totale non è calcolabile.':'Calcolo provvisorio sui colli previsti: inserisci i colli confermati per aggiornare la valutazione.');
  if(!(Number(f.obiettivoVent)>0)||!(Number(f.obiettivoReparto)>0))avvisi.push('Obiettivi mancanti: aggiorna la configurazione e il riferimento.');
  if(r.budgetIncompleti.length)avvisi.push('Budget non definito per: '+r.budgetIncompleti.map(a=>a.nome).join(', ')+'. Le relative ore sono mantenute nel confronto complessivo.');
  if(r.esuberoBudget>.01)avvisi.push('Anche rispettando i budget delle mansioni restano '+h(r.esuberoBudget)+' oltre il limite complessivo. Il rispetto dei singoli budget non basta a raggiungere '+f.obiettivoReparto+' colli/ora.');
  document.getElementById('ops-risultato').innerHTML=`<div class="card"><div class="ct">3. Indicazioni per la giornata</div>${r.errori.map(e=>'<div class="alert aerr">'+opsEscape(e)+'</div>').join('')}${avvisi.map(e=>'<div class="alert awarn">'+opsEscape(e)+'</div>').join('')}<p style="font-size:15px;line-height:1.5"><b>${opsEscape(opsBilancioChiaroOF(r))}</b></p><div class="stats"><div class="stat"><div class="n">${h(r.oreOperative)}</div><div class="l">Ore operative disponibili</div></div><div class="stat"><div class="n">${h(r.massimo)}</div><div class="l">Limite per ${f.obiettivoReparto??'—'} colli/ora</div></div><div class="stat"><div class="n">${r.prod==null?'—':r.prod.toFixed(1)}</div><div class="l">Colli/ora attesi</div></div><div class="stat ${r.ridurre>0?'err':''}"><div class="n">${r.ridurre==null?'—':r.ridurre>0?h(r.ridurre):h(r.margine)}</div><div class="l">${r.ridurre>0?'Da recuperare sul totale':'Margine rispetto al limite'}</div></div></div><p>Totale disponibile con formazione: <b>${h(r.oreTotali)}</b>. ${r.formazioneEsclusa?'La formazione è esclusa dal calcolo operativo.':'La formazione è compresa nel calcolo operativo.'}</p><div class="tw"><table><thead><tr><th>Mansione</th><th>Programmate</th><th>Mancanti</th><th>Ore aggiunte</th><th>Disponibili</th><th>Budget aggiornato</th><th>Indicazione</th></tr></thead><tbody>${r.righe.map(a=>`<tr><td>${opsEscape(a.nome)}</td><td>${h(a.programmate)}</td><td>${h(a.assenti)}</td><td>${h(a.aggiunte||0)}</td><td>${h(a.disponibili)}</td><td>${h(a.budget)}</td><td>${a.id===18&&r.formazioneEsclusa?'Formazione separata':a.delta==null?'Budget da definire':a.delta>.01?'<span class="pill pr">'+h(a.delta)+' oltre budget</span>':a.delta<-.01?'<span class="pill py">'+h(-a.delta)+' da valutare per copertura</span>':'In linea'}</td></tr>`).join('')}</tbody></table></div><p class="cfg-note">Le differenze per mansione e lo scostamento totale sono due confronti distinti: non sommarli. Le ore mancanti non indicano una sostituzione automatica; la copertura per fascia oraria resta da verificare dal responsabile.</p></div>`;
  document.getElementById('ops-salva').disabled=r.errori.length>0;aggiornaStatoSalvataggioOF();disegnaConsigliOF(r);return r;
}
async function aggiornaFonteGestioneOF(){
  if(!OPS_OF||!confirm('Aggiornare i turni di riferimento, i parametri e le assenze già registrate? Colli confermati e disponibilità inserite restano nella valutazione; controllali rispetto al nuovo programma.'))return;
  const data=OPS_OF.data,richiesta=++OPS_OF_RICHIESTA;
  try{const fonte=await opsLeggiFonte(data);if(richiesta!==OPS_OF_RICHIESTA||OPS_OF?.data!==data||CASSANO_TAB_ATTIVA!=='giornata')return;const inclusi=new Set(opsPersone(fonte).map(p=>p.chiave));
    fonte.rinforzi=(OPS_OF.fonte.rinforzi||[]).filter(r=>!inclusi.has('id:'+r.id_dipendente));
    if(fonte.rinforzi.length!==(OPS_OF.fonte.rinforzi||[]).length)toast('Rinforzi ora nel programma conteggiati una sola volta. Verifica le disponibilità.','warn');
    OPS_OF.fonte=fonte;OPS_OF.dirty=true;disegnaGestioneGiornataOF();}catch(e){toast('Riferimento non aggiornato: '+e.message,'err');}
}
async function salvaGestioneGiornataOF(){
  if(!OPS_OF||!SESSIONE_CASSANO)return;const r=aggiornaRisultatoGestioneOF();if(r.errori.length)return;
  const o=OPS_OF,pulsante=document.getElementById('ops-salva'),payload={Data:o.data,ID_Magazzino:1,ID_Reparto:2,ColliConfermati:o.colli,Disponibilita:structuredClone(o.disponibilita),Fonte:structuredClone(o.fonte),Note:o.note};pulsante.disabled=true;
  try{
    let q=o.versione==null?sb.from('GestioneGiornataOrtofrutta').insert(payload):sb.from('GestioneGiornataOrtofrutta').update(payload).eq('Data',o.data).eq('Versione',o.versione);
    const res=await q.select('Versione,AggiornatoIl').maybeSingle();if(res.error){if(res.error.code==='23505')throw new Error('Un altro responsabile ha già salvato questa giornata. Ricarica prima di continuare.');throw new Error(res.error.message);}if(!res.data)throw new Error('La giornata è stata modificata da un altro responsabile. Ricarica prima di continuare.');
    if(OPS_OF===o){o.versione=res.data.Versione;o.aggiornato=res.data.AggiornatoIl;o.dirty=JSON.stringify(payload)!==JSON.stringify({Data:o.data,ID_Magazzino:1,ID_Reparto:2,ColliConfermati:o.colli,Disponibilita:o.disponibilita,Fonte:o.fonte,Note:o.note});aggiornaStatoSalvataggioOF();}toast('Situazione giornata salvata. Turni originali invariati.');
  }catch(e){toast('Salvataggio non completato: '+e.message,'err');}finally{if(document.body.contains(pulsante))pulsante.disabled=false;}
}
window.addEventListener('beforeunload',event=>{if(OPS_OF?.dirty){event.preventDefault();event.returnValue='';}});

// Graduatorie indicative: nessuna modifica automatica del programma.
function opsUsaSaldoOF(statistiche){
  const data=String(statistiche.data||''),rif=String(statistiche.riferimento||'');
  return /^\d{4}-\d{2}-\d{2}$/.test(data)&&Number(data.slice(8))>=8&&rif.slice(0,7)===data.slice(0,7)&&Number(rif.slice(8))>=7;
}
function calcolaConsigliOF(fonte,disponibilita,modello,statistiche,idAttivita){
  const a=modello.righe.find(x=>Number(x.id)===Number(idAttivita)),riduzioni=[],aggiunte=[],daVerificare=[],usaSaldo=opsUsaSaldoOF(statistiche),vent=Number(idAttivita)===15;
  if(!a||modello.errori.length)return{riduzioni,aggiunte,daVerificare,taglio:0,aggiunta:0,usaSaldo};
  const persone=new Map(opsPersone(fonte).map(p=>[p.chiave,p]));
  for(const s of statistiche.persone||[]){
    const k='id:'+s.id,p=persone.get(k),d=disponibilita[k]||(p?opsDisponibilitaDefault(fonte,p):{stato:'presente'});
    if(['assente','malattia','non_presentato'].includes(d.stato)||s.assente_giornata||!s.contratto_valido)continue;
    const mansione=p?.attivita.get('a:'+idAttivita);
    const extraOF=p&&!p.rinforzo?(d.extraOF||[]).find(x=>x.chiave==='a:'+idAttivita)?.ore||0:0;
    const ore=extraOF+(mansione?(d.stato==='parziale'?Number(d.ore?.[mansione.chiave]??mansione.ore):mansione.ore):0);
    const esperienza=s.esperienza?.[String(idAttivita)];
    const abilitato=(s.abilitate||[]).some(x=>Number(x)===Number(idAttivita));
    const storico=Number(esperienza?.ore)>=20&&Number(esperienza?.giorni)>=3;
    const campione=Number(s.ore_campione)>=20&&Number(s.giorni_campione)>=5&&!s.voice_ambiguo&&Number(s.produttivita)>0;
    const saldo=s.saldo==null?null:Number(s.saldo);
    const candidato={...s,saldo,oreDisponibili:ore,campione,abilitato,storico,programmato:ore>0};
    const riducibile=a.delta>.01&&ore>0,aggiungibile=a.delta<-.01&&(abilitato||storico)&&!s.altre_fasce_programmate&&!p?.rinforzo&&!extraOF;
    if(!riducibile&&!aggiungibile)continue;
    // La produttività sconosciuta non diventa mai una bassa produttività.
    if((usaSaldo&&(saldo==null||!Number.isFinite(saldo)))||(vent&&!campione)){daVerificare.push(candidato);continue;}
    if(riducibile)riduzioni.push(candidato);
    if(aggiungibile)aggiunte.push(candidato);
  }
  const produttivita=(x,y,direzione)=>vent?direzione*(Number(x.produttivita)-Number(y.produttivita)):0;
  riduzioni.sort((x,y)=>(usaSaldo?y.saldo-x.saldo:0)||produttivita(x,y,1)||x.nome.localeCompare(y.nome,'it'));
  aggiunte.sort((x,y)=>(usaSaldo?x.saldo-y.saldo:0)||produttivita(x,y,-1)||Number(y.abilitato)-Number(x.abilitato)||x.nome.localeCompare(y.nome,'it'));
  let residuo=Math.max(0,a.delta||0);
  for(const p of riduzioni){p.oreProposte=Math.min(residuo,p.oreDisponibili);residuo=Math.max(0,residuo-p.oreProposte);}
  return{riduzioni,aggiunte,daVerificare,taglio:Math.max(0,a.delta||0),aggiunta:Math.max(0,-(a.delta||0)),residuo,usaSaldo};
}
async function caricaConsigliOF(){
  if(!OPS_OF)return;const data=OPS_OF.data,req=++OPS_OF_CONSIGLI_REQ;
  OPS_OF_CONSIGLI={data,loading:true};aggiornaRisultatoGestioneOF();
  try{const r=await sb.rpc('nexus_consigli_personale_of',{p_data:data});if(r.error)throw new Error(r.error.message);if(req!==OPS_OF_CONSIGLI_REQ||OPS_OF?.data!==data)return;
    if(!r.data||!Array.isArray(r.data.persone)||r.data.data!==data)throw new Error('Risposta incompleta: riprova il caricamento.');
    OPS_OF_CONSIGLI={data,stats:r.data};
  }catch(e){if(req!==OPS_OF_CONSIGLI_REQ||OPS_OF?.data!==data)return;OPS_OF_CONSIGLI={data,error:e.message};}
  if(CASSANO_TAB_ATTIVA==='giornata')aggiornaRisultatoGestioneOF();
}
function opsDurataConsiglioOF(n){
  if(n==null||!Number.isFinite(Number(n)))return '—';
  const minuti=Math.round(Math.abs(Number(n))*60),h=Math.floor(minuti/60),m=minuti%60;
  return (Number(n)<0?'−':'')+(h?h+' h':'')+(m?(h?' ':'')+m+' min':'')||'0 h';
}
function opsBilancioChiaroOF(modello){
  if(modello.ridurre==null)return 'Inserisci i colli e gli obiettivi per calcolare quante ore servono.';
  return modello.ridurre>.01?'Per raggiungere l’obiettivo complessivo devi recuperare '+opsDurataConsiglioOF(modello.ridurre)+'.':'Con le ore disponibili raggiungi già l’obiettivo complessivo. Hai ancora '+opsDurataConsiglioOF(modello.margine)+' di margine: non serve un taglio obbligatorio per raggiungerlo.';
}
function disegnaConsigliOF(modello){
  const el=document.getElementById('ops-consigli');if(!el||!OPS_OF)return;
  const cache=OPS_OF_CONSIGLI?.data===OPS_OF.data?OPS_OF_CONSIGLI:null;
  const attivita=modello.righe.filter(a=>a.id!=null&&a.id!==18&&a.budget!=null);
  if(!attivita.some(a=>Number(a.id)===Number(OPS_OF_MANSIONE)))OPS_OF_MANSIONE=attivita[0]?.id;
  let html=`<style>
  #ops-consigli{font-size:14px;line-height:1.55}#ops-consigli .of-lead{font-size:17px;font-weight:700;margin:16px 0 8px}
  #ops-consigli .of-box{border:1px solid #d5e5dd;border-left:4px solid #009b4c;border-radius:6px;padding:16px;margin:12px 0;background:#f7fbf8}
  #ops-consigli .of-person{border:1px solid #dbe1de;border-radius:6px;padding:16px;margin:10px 0;background:white}
  #ops-consigli .of-person h4{font-family:inherit;font-size:17px;line-height:1.4;margin:0 0 8px;color:#153a27}
  #ops-consigli p{margin:8px 0}#ops-consigli .of-action{font-size:17px;font-weight:700;color:#116838}
  #ops-consigli .of-muted{color:#536158}#ops-consigli details{margin-top:16px}#ops-consigli summary{cursor:pointer;font-size:14px;font-weight:600}
  #ops-consigli select,#ops-consigli button{font-size:14px;padding:8px 12px}
  </style><div class="card"><div class="ct">4. Chi valutare e cosa fare</div><div class="brow"><label>Mansione <select onchange="OPS_OF_MANSIONE=Number(this.value);aggiornaRisultatoGestioneOF()">${attivita.map(a=>`<option value="${Number(a.id)}" ${Number(a.id)===Number(OPS_OF_MANSIONE)?'selected':''}>${opsEscape(a.nome)}</option>`).join('')}</select></label><button class="btn bo" onclick="caricaConsigliOF()" ${cache?.loading?'disabled':''}>${cache?.loading?'Caricamento…':cache?.stats?'Aggiorna consigli':'Mostra chi valutare'}</button></div>`;
  if(cache?.error)html+='<div class="alert aerr">'+opsEscape(cache.error)+'</div>';
  if(cache?.stats){
    const st=cache.stats,r=calcolaConsigliOF(OPS_OF.fonte,OPS_OF.disponibilita,modello,st,OPS_OF_MANSIONE),vent=Number(OPS_OF_MANSIONE)===15,nome=attivita.find(a=>Number(a.id)===Number(OPS_OF_MANSIONE))?.nome||'Mansione';
    html+=`<p><b>${r.usaSaldo?'Dall’8 del mese: considero anche le ore contrattuali.':'Primi 7 giorni: le ore contrattuali non influenzano i consigli.'}</b><br>${r.usaSaldo?'Per togliere ore do precedenza a chi è più avanti sul proprio monte ore; per aggiungerle a chi è più indietro. '+(vent?'A parità di saldo considero la produttività.':'Considero solo persone compatibili con la mansione.'):(vent?'Valuto la mansione e la produttività storica: più bassa per ridurre, più alta per aggiungere.':'Valuto chi è già programmato nella mansione o è abilitato; per le aggiunte considero anche l’esperienza storica. Non essendoci una produttività individuale per questa mansione, i nominativi equivalenti sono in ordine alfabetico.')}</p>`;
    if(!r.usaSaldo&&Number(OPS_OF.data.slice(8))>=8)html+='<p class="of-muted">Non sono ancora maturati i primi 7 giorni del mese nei dati disponibili: il confronto contrattuale è rimandato.</p>';
    html+=`<div class="of-box"><b>Sul totale della giornata</b><p>${opsEscape(opsBilancioChiaroOF(modello))}</p></div>`;
    if(modello.errori.length)html+='<p>Correggi i dati della giornata prima di valutare i nominativi.</p>';
    else if(r.taglio>.01){
      html+=`<p class="of-lead">${opsEscape(nome)}: ${opsDurataConsiglioOF(r.taglio)} oltre il budget della mansione</p><p>Se vuoi allineare questa mansione al suo budget, valuta questa riduzione. Il confronto con l’obiettivo complessivo è quello indicato sopra.</p>`;
      const proposte=r.riduzioni.filter(p=>p.oreProposte>.001);
      html+=opsSchedeConsigliOF(proposte,true,vent,r.usaSaldo);
      if(r.residuo>.01)html+=`<div class="alert awarn">Restano ${opsDurataConsiglioOF(r.residuo)} da valutare manualmente: i nominativi con dati sufficienti non coprono tutta la riduzione.</div>`;
      const alternative=r.riduzioni.filter(p=>!(p.oreProposte>.001)).slice(0,3);
      if(alternative.length)html+=`<details><summary>Altre ${alternative.length} persone da valutare in alternativa</summary><p>Alternative alla proposta: queste ore non vanno sommate alla riduzione sopra.</p>${opsSchedeConsigliOF(alternative,true,vent,r.usaSaldo,true)}</details>`;
    }else if(r.aggiunta>.01){
      html+=`<p class="of-lead">${opsEscape(nome)}: mancano ${opsDurataConsiglioOF(r.aggiunta)} rispetto al budget</p><p>Valuta queste persone per coprire il lavoro. Prima verifica se puoi spostare ore da una mansione con esubero. Non è un invito automatico ad aggiungere tutte le ore.</p>`;
      html+=opsSchedeConsigliOF(r.aggiunte.slice(0,3),false,vent,r.usaSaldo);
      if(r.aggiunte.length>3)html+=`<details><summary>Altri ${r.aggiunte.length-3} nominativi compatibili</summary>${opsSchedeConsigliOF(r.aggiunte.slice(3),false,vent,r.usaSaldo)}</details>`;
    }else html+='<p class="of-lead">Questa mansione è in linea: nessuna proposta di modifica.</p>';
    if(r.daVerificare.length)html+=`<details><summary>${r.daVerificare.length} persone da verificare a parte</summary><p>Non entrano nell’ordine dei consigli perché ${r.usaSaldo?'manca un saldo contrattuale attendibile oppure ':''}manca un campione sufficiente di produttività. Un dato mancante non equivale a una prestazione bassa.</p><p>${r.daVerificare.map(p=>opsEscape(p.nome)).join(', ')}</p></details>`;
    html+=`<details><summary>Come vengono scelti i nominativi</summary><p>Gli assenti sono esclusi. Per ridurre ore considero le persone già programmate nella mansione; per aggiungerle considero abilitazioni o almeno 20 ore in 3 giornate di esperienza. Chi è programmato in altri reparti non viene proposto per aggiunte.</p><p>Produttività di ventilazione: storico ${opsEscape(st.storico_dal)} – ${opsEscape(st.storico_al)}, almeno 20 ore e 5 giornate con colli e ore abbinati sulla stessa data.</p>${r.usaSaldo?`<p>Saldo fino al ${opsEscape(st.riferimento)}: ore registrate + assenze riconosciute − ore attese dal piano contrattuale. È indicativo, dipende dagli inserimenti e non certifica straordinari. Piano letto da lunedì: 5 valori = lun–ven, 6 = lun–sab, 7 = lun–dom; verificare che corrisponda al piano reale.</p>`:'<p>Il confronto con il monte ore contrattuale parte dall’8 del mese, dopo 7 giorni maturati. Nei primi 7 giorni non viene usato né per ordinare né per escludere persone.</p>'}</details><p class="of-muted">Decide il responsabile: verifica disponibilità, orari e riposi. Nessuna modifica automatica ai turni.</p>`;
  }else if(!cache?.loading)html+='<p>Premi “Mostra chi valutare” per vedere proposte concrete con nominativi, ore e motivazione.</p>';
  el.innerHTML=html+'</div>';
}
function opsSchedeConsigliOF(lista,taglio,vent,usaSaldo,alternativa=false){
  if(!lista.length)return '<p>Nessun nominativo proponibile con i dati disponibili. Verifica manualmente.</p>';
  return lista.map((p,i)=>{
    const motivi=[];
    if(taglio)motivi.push('È già programmato in questa mansione per '+opsDurataConsiglioOF(p.oreDisponibili)+'.');
    else motivi.push(p.abilitato?'È abilitato alla mansione.':'Ha esperienza nella mansione; conferma l’abilitazione prima di assegnarlo.');
    if(vent)motivi.push('Produttività storica: <b>'+Number(p.produttivita).toLocaleString('it-IT',{maximumFractionDigits:1})+' colli/ora</b>.');
    if(usaSaldo)motivi.push(p.saldo>0?'Ha '+opsDurataConsiglioOF(p.saldo)+' in più rispetto alle ore attese fino a ieri.':p.saldo<0?'Ha '+opsDurataConsiglioOF(-p.saldo)+' da recuperare rispetto alle ore attese fino a ieri.':'È in linea con le ore attese fino a ieri.');
    return `<article class="of-person"><h4>${alternativa?'Alternativa':taglio?'Proposta '+(i+1):'Da valutare '+(i+1)} · ${opsEscape(p.nome)}</h4><p class="of-action">${taglio?alternativa?'Puoi valutare una riduzione, fino alle '+opsDurataConsiglioOF(p.oreDisponibili)+' disponibili.':'Valuta di togliere '+opsDurataConsiglioOF(p.oreProposte)+'.':'Valuta di aggiungere ore in questa mansione.'}</p><p><b>Perché:</b> ${motivi.join(' ')}</p>${!taglio?'<p class="of-muted">Disponibilità e quantità di ore da concordare con il responsabile.</p>':''}<details><summary>Vedi i dati di supporto</summary>${vent?`<p>Produttività calcolata su ${opsDurataConsiglioOF(p.ore_campione)} e ${Number(p.giorni_campione)} giornate abbinate. Giornate senza colli abbinati, escluse dalla media: ${Number(p.giorni_senza_colli)||0}.</p>`:''}${usaSaldo?`<p>Ore lavorate: ${opsDurataConsiglioOF(p.ore_lavorate)}. Ore attese: ${opsDurataConsiglioOF(p.ore_attese)}. Assenze riconosciute: ${opsDurataConsiglioOF(p.ore_assenze_riconosciute)}.</p>`:'<p>Ore contrattuali escluse dal consiglio in questa fase del mese.</p>'}</details></article>`;
  }).join('');
}

function filtraPersoneGestioneOF(valore){
  if(!OPS_OF)return;
  OPS_OF.filtroPersona=String(valore||'');
  const normalizza=s=>String(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('it');
  const parole=normalizza(OPS_OF.filtroPersona).trim().split(/\s+/).filter(Boolean);
  const righe=[...document.querySelectorAll('#ops-content [data-ops-persona]')];
  let visibili=0;
  righe.forEach(r=>{const nome=normalizza(r.dataset.opsPersona),mostra=parole.every(p=>nome.includes(p));r.hidden=!mostra;if(mostra)visibili++;});
  const esito=document.getElementById('ops-esito-filtro');
  if(esito)esito.textContent=visibili?visibili+' di '+righe.length+' persone':righe.length?'Nessuna persona trovata':'Nessuna persona programmata';
}
function azzeraFiltroPersoneOF(){
  const input=document.getElementById('ops-cerca-persona');
  if(input)input.value='';
  filtraPersoneGestioneOF('');
  input?.focus();
}

function opsTogliRinforzo(i){
  const o=OPS_OF,p=opsPersone(o.fonte)[i];
  if(!p?.rinforzo||!confirm('Rimuovere '+p.nome+' dai rinforzi della giornata?'))return;
  o.fonte.rinforzi=o.fonte.rinforzi.filter(r=>'id:'+r.id_dipendente!==p.chiave);
  delete o.disponibilita[p.chiave];o.dirty=true;o.filtroPersona='';disegnaGestioneGiornataOF();
}
function opsApriRinforzo(i){
  const o=OPS_OF,f=o.fonte,persone=opsPersone(f),p=persone[i];
  const precedente=(f.rinforzi||[]).find(r=>'id:'+r.id_dipendente===p?.chiave);
  const presenti=new Set(persone.map(x=>x.chiave)),att=attivitaProgrammazioneReparto(2);
  const candidati=DIPENDENTI.filter(d=>!presenti.has('id:'+d.ID_Dipendente));
  const box=document.createElement('dialog');
  box.style.cssText='width:min(440px,93vw);box-sizing:border-box;border:1px solid #ccd8d4;border-radius:12px;padding:20px;color:inherit';
  box.innerHTML=`<form style="display:grid;gap:12px">
    <strong>${precedente?'Modifica rinforzo':'Aggiungi persona'} · ${opsEscape(o.data.split('-').reverse().join('/'))}</strong>
    ${precedente?'<b>'+opsEscape(p.nome)+'</b>':'<input class="in" type="search" aria-label="Cerca dipendente" placeholder="Cerca per nome o cognome" autofocus><select class="in" size="5" style="height:auto;width:100%" required aria-label="Dipendente"></select>'}
    <label>Mansione<select class="in" style="width:100%" name="mansione" required><option value="">Scegli mansione…</option>${att.map((a,j)=>`<option value="${j}" ${precedente&&opsChiaveAttivita(precedente)===opsChiaveAttivita({...a,id_catalogo_programmazione:a.id_catalogo})?'selected':''}>${opsEscape(a.nome)}</option>`).join('')}</select></label>
    <label>Ore di rinforzo <input class="in" name="ore" type="number" min="0.25" max="24" step="0.25" required value="${opsEscape(precedente?.ore??'')}" inputmode="decimal"></label>
    <small>Solo per questa giornata. La programmazione settimanale resta invariata.</small>
    <div role="status"></div><div class="brow"><button type="button" class="btn bo">Annulla</button><button type="submit" class="btn bp">${precedente?'Applica':'Aggiungi'}</button></div></form>`;
  const form=box.querySelector('form'),msg=box.querySelector('[role=status]'),lista=box.querySelector('[aria-label="Dipendente"]'),btn=form.querySelector('[type=submit]');
  if(lista){
    const cerca=form.querySelector('[type=search]');
    cerca.oninput=()=>{
      const parole=normalizzaNomePlanner(cerca.value).split(/\s+/);
      const risultati=candidati.filter(d=>parole.every(x=>normalizzaNomePlanner(d.Nome).includes(x)));
      lista.replaceChildren(...risultati.map(d=>new Option(d.Nome+' · ID '+d.ID_Dipendente,String(d.ID_Dipendente))));
      lista.selectedIndex=risultati.length===1?0:-1;
      msg.textContent=risultati.length?'':'Nessuna persona trovata fuori dal turno Ortofrutta.';
    };cerca.oninput();
  }
  form.querySelector('[type=button]').onclick=()=>box.close();
  box.onclose=()=>box.remove();
  form.onsubmit=async e=>{
    e.preventDefault();if(btn.disabled)return;
    const d=precedente||candidati.find(x=>String(x.ID_Dipendente)===lista.value),a=att[form.elements.mansione.value],ore=Number(form.elements.ore.value);
    if(!d||!a||!form.checkValidity())return;
    const id=precedente?d.id_dipendente:d.ID_Dipendente,k='id:'+id,nome=precedente?p.nome:d.Nome;
    btn.disabled=true;msg.textContent='Verifica disponibilità…';
    try{
      const ass=await sb.from('Assenze').select('ID_Dipendente').eq('Data',o.data).eq('ID_Dipendente',id).limit(1);
      if(ass.error)throw ass.error;
      if(!box.open||OPS_OF!==o||o.fonte!==f)return;
      if(ass.data.length){msg.textContent='Assenza registrata in Nexus per questa giornata.';return;}
      if(!precedente&&opsPersone(f).some(x=>x.chiave===k)){msg.textContent='Persona già presente.';return;}
      const r={id_dipendente:id,nome,id_attivita:a.id_attivita,id_catalogo_programmazione:a.id_catalogo,attivita:a.nome,ore};
      f.rinforzi=[...(f.rinforzi||[]).filter(x=>'id:'+x.id_dipendente!==k),r];
      const stato=precedente?o.disponibilita[k]?.stato||'presente':'presente';
      const valore=o.disponibilita[k]?.ore?.[opsChiaveAttivita(r)];
      o.disponibilita[k]={stato,ore:stato==='parziale'?{[opsChiaveAttivita(r)]:Math.min(ore,Number(valore??ore))}:{}};
      o.dirty=true;o.filtroPersona='';box.close();disegnaGestioneGiornataOF();
      const indice=opsPersone(f).findIndex(x=>x.chiave===k);
      document.querySelectorAll('#ops-content [data-ops-persona]')[indice]?.scrollIntoView({block:'center'});
    }catch(err){msg.textContent='Verifica non riuscita. '+err.message;}finally{btn.disabled=false;}
  };
  document.body.append(box);box.showModal();
}

function opsRiepilogoExtraOF(p,d,i){
  const attivo=['presente','parziale'].includes(d.stato),extra=d.extraOF||[];
  const righe=extra.map(a=>'<br><small>+ '+Number(a.ore).toLocaleString('it-IT')+' h · '+opsEscape(a.nome)+'</small>').join('');
  return '<br><button type="button" class="btn bo bsm" onclick="opsApriOreExtraOF('+i+')" '+(attivo?'':'disabled')+'>+ Ore</button>'+righe+(!attivo&&extra.length?'<br><small>Ore aggiunte escluse per assenza</small>':'');
}
function opsApriOreExtraOF(i){
  const o=OPS_OF,p=opsPersone(o.fonte)[i];
  if(!p||p.rinforzo)return;
  const d=o.disponibilita[p.chiave]||opsDisponibilitaDefault(o.fonte,p);
  if(!['presente','parziale'].includes(d.stato))return;
  const voci=new Map(p.attivita);
  for(const a of attivitaProgrammazioneReparto(2)){
    const chiave=opsChiaveAttivita({id_attivita:a.id_attivita,id_catalogo_programmazione:a.id_catalogo});
    if(!voci.has(chiave))voci.set(chiave,{chiave,id:a.id_attivita,nome:a.nome});
  }
  for(const a of d.extraOF||[])if(!voci.has(a.chiave))voci.set(a.chiave,a);
  const lista=[...voci.values()],box=document.createElement('dialog');
  box.style.cssText='width:min(450px,94vw);max-height:88vh;overflow:auto;box-sizing:border-box;border:1px solid #ccd8d4;border-radius:12px;padding:18px;color:inherit';
  box.innerHTML=`<form>
    <strong>Ore aggiuntive · ${opsEscape(p.nome)}</strong>
    <p>Indica solo le ore in più per ogni mansione. Per toglierle, lascia il campo vuoto o inserisci 0.</p>
    ${lista.map(a=>{
      const base=p.attivita.get(a.chiave),extra=(d.extraOF||[]).find(x=>x.chiave===a.chiave);
      return `<label style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin:8px 0"><span>${opsEscape(a.nome)}${base?'<br><small>'+base.ore.toLocaleString('it-IT')+' h programmate</small>':''}</span><input type="number" class="in" style="width:92px" min="0" max="24" step="0.25" inputmode="decimal" placeholder="0" value="${opsEscape(extra?.ore??'')}"></label>`;
    }).join('')}
    <div role="alert"></div><div class="brow" style="position:sticky;bottom:0;background:white;padding:8px 0"><button type="button" class="btn bo">Annulla</button><button type="submit" class="btn bp">Applica</button></div></form>`;
  box.querySelector('button').onclick=()=>box.close();
  box.onclose=()=>box.remove();
  box.querySelector('form').onsubmit=e=>{
    e.preventDefault();if(OPS_OF!==o)return box.close();
    const extraOF=[...box.querySelectorAll('input')].map((el,j)=>({chiave:lista[j].chiave,id:lista[j].id,nome:lista[j].nome,ore:Number(el.value)})).filter(a=>a.ore>0);
    const base=[...p.attivita.values()].reduce((n,a)=>n+Number(d.stato==='parziale'&&d.ore?.[a.chiave]!==''?(d.ore?.[a.chiave]??a.ore):a.ore),0);
    if(extraOF.length&&base+extraOF.reduce((n,a)=>n+a.ore,0)>24){box.querySelector('[role=alert]').textContent='Il totale supera 24 ore. Controlla le ore aggiunte.';return;}
    o.disponibilita[p.chiave]={...d,extraOF};o.dirty=true;
    box.close();disegnaGestioneGiornataOF();
  };
  document.body.append(box);box.showModal();
}
