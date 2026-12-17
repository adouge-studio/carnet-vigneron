/* =========================================================
   Mesurer une zone sur la photo aérienne et en déduire le nombre de pieds
   =========================================================
   - On touche les coins de la zone en faisant le tour : toutes les formes marchent
     (rectangle, triangle, bord courbe…).
   - Surface × pieds par hectare = nombre de pieds.
   - Photos : IGN (Géoplateforme), gratuites et sans clé. Seules les images de l'endroit
     regardé sont demandées ; les mesures restent sur le téléphone.
   Ce fichier utilise $, esc, num, vide, demander, informer, toast et S, définis dans index.html. */

const TUILES = (z,x,y) => 'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTHOIMAGERY.ORTHOPHOTOS'
  + `&STYLE=normal&FORMAT=image/jpeg&TILEMATRIXSET=PM&TILEMATRIX=${z}&TILECOL=${x}&TILEROW=${y}`;
const RECHERCHE = q => `https://data.geopf.fr/geocodage/search?limit=5&q=${encodeURIComponent(q)}`;
const VUE_CARTE = 'cv-carte';              // dernier endroit regardé
const ZOOM_MIN = 4, ZOOM_MAX = 21.5, ZOOM_PHOTO = 19, ZOOM_DESSIN = 16;

/* ---------- Calculs ---------- */
const versCarte = ([lat,lng]) => [ (lng+180)/360, (1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)/2 ];
const versGeo = (x,y) => [ Math.atan(Math.sinh(Math.PI*(1-2*y)))*180/Math.PI, x*360-180 ];
// Coordonnées en mètres autour de la zone (ellipsoïde WGS84), assez précis pour des parcelles
function enMetres(pts){
  const la0 = pts.reduce((a,p)=>a+p[0],0)/pts.length, lo0 = pts[0][1], r=Math.PI/180;
  const a=6378137, e2=0.00669437999014, w=Math.sqrt(1-e2*Math.sin(la0*r)**2);
  const M=a*(1-e2)/w**3, N=a/w;
  return pts.map(([la,lo])=>[ (lo-lo0)*r*N*Math.cos(la0*r), (la-la0)*r*M ]);
}
function surfaceM2(pts){
  if (!pts || pts.length<3) return 0;
  const m=enMetres(pts); let s=0;
  for (let i=0;i<m.length;i++){ const b=m[(i+1)%m.length]; s+=m[i][0]*b[1]-b[0]*m[i][1]; }
  return Math.abs(s)/2;
}
function longueurM(a,b){ const [p,q]=enMetres([a,b]); return Math.hypot(p[0]-q[0],p[1]-q[1]); }
// Vrai si le tour se croise lui-même (coins touchés dans le désordre)
function seCroise(pts){
  const n=pts.length, cote=(a,b,c)=>Math.sign((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]));
  for (let i=0;i<n;i++) for (let k=i+2;k<n;k++){
    if (i===0 && k===n-1) continue;
    const a=pts[i], b=pts[i+1], c=pts[k], d=pts[(k+1)%n];
    if (cote(a,b,c)*cote(a,b,d)<0 && cote(c,d,a)*cote(c,d,b)<0) return true;
  }
  return false;
}
const surfaceTexte = m2 => m2>=10000 ? `${num(m2/10000,2)} ha` : `${num(m2,0)} m²`;
// Chiffre de départ quand on ne sait rien de la vigne : affiché comme tel, à corriger par l'utilisateur
const DENSITE_DEF = 3600;
// Pieds par hectare : celui de la parcelle s'il est connu, sinon le dernier utilisé
function densiteDe(p){
  return Math.round(+p?.densite || (+p?.pieds && +p?.surface ? p.pieds/p.surface : 0) || +S.settings.densite || 0);
}
const densiteOuDepart = p => densiteDe(p) || DENSITE_DEF;
// r.sure : nombre connu ou vérifié par l'utilisateur. Le chiffre de départ n'est pas repris pour les autres parcelles.
function retenirDensite(p, r){ if (r.sure && r.densite) S.settings.densite=r.densite; if (p) p.densite=r.densite; }
// Zones déjà mesurées pour une tâche sur une parcelle, cette année (pour voir ce qui est déjà fait)
function zonesFaites(pid, tache, annee, saufJour){
  const out=[];
  for (const [k,j] of Object.entries(S.jours)) if (k.startsWith(annee+'-') && k!==saufJour)
    for (const l of j.lignes||[]) if ((l.parcelleId||'')===(pid||'') && l.tache===tache) for (const z of l.zones||[]) out.push(z.pts);
  return out;
}

/* ---------- Position refusée : où la débloquer ----------
   iPhone : l'application installée n'a souvent pas sa propre ligne dans les réglages, et iOS (18, 26, 27) peut
   refuser la position sans rien demander alors qu'elle marche dans Safari. Seule la réinitialisation
   « Localisation et confidentialité » débloque alors la demande. */
function aidePosition(){
  const li=l=>`<ol style="margin:8px 0;padding-left:20px;text-align:left">${l.map(x=>`<li style="margin:6px 0">${x}</li>`).join('')}</ol>`;
  const sans='<p class="small muted" style="margin:8px 0 0">Vous pouvez aussi vous en passer : cherchez votre commune en haut de la carte, puis touchez les coins.</p>';
  if (estIOS && estInstallee()) return `<b>L'iPhone bloque la position</b>${li([
      "Réglages → <b>Confidentialité et sécurité</b> → <b>Service de localisation</b> : il doit être activé. Dans la liste, ouvrez <b>Sites web Safari</b> (pas le nom de l'application) et choisissez « Lorsque l'app est active ».",
      "Fermez complètement le carnet, rouvrez-le et touchez la cible. Répondez <b>Autoriser</b>.",
      "Toujours bloqué ? Réglages → <b>Général</b> → <b>Transférer ou réinitialiser l'iPhone</b> → <b>Réinitialiser</b> → <b>Réinitialiser localisation et confidentialité</b>. Votre carnet est gardé, mais toutes vos applications redemanderont leurs autorisations."])}
      <p class="small" style="margin:8px 0 0"><b>Ne supprimez pas l'icône du carnet</b> et ne choisissez pas « Effacer contenu et réglages » : vos données seraient perdues.</p>${sans}`;
  if (estIOS) return `<b>Safari bloque la position</b>${li([
      "Réglages → <b>Confidentialité et sécurité</b> → <b>Service de localisation</b> → <b>Sites web Safari</b> : « Lorsque l'app est active ».",
      "Réglages → <b>Apps</b> → <b>Safari</b> → <b>Position</b> : « Demander » ou « Autoriser ».",
      "Rechargez la page et touchez la cible."])}${sans}`;
  return `<b>La position est refusée</b>${li([
      "Vérifiez que la <b>position</b> du téléphone est activée.",
      "Réglages → <b>Applications</b> → Carnet du Vigneron (ou votre navigateur) → <b>Autorisations</b> → <b>Position</b> : Autoriser.",
      "Rouvrez le carnet et touchez la cible."])}${sans}`;
}

/* ---------- L'outil ----------
   o = { titre, points, contour, faites, densite, bouton, voisines, sansPieds, gain }
   gain : fonction (pieds) => texte de ce que ça rapporte.
   voisines : autres parcelles déjà tracées [{nom, pts}], montrées pour se repérer.
   sansPieds : la surface seule suffit (contour d'une parcelle), le nombre de pieds est facultatif.
   Renvoie { pts, m2, pieds, densite, sure }, ou null si on ferme sans valider. */
function mesurer(o){
  return new Promise(fini=>{
    let pts=(o.points||[]).map(p=>[...p]), avant=[], vue=null, gps=null, veille=null, suivre=false;
    const depart=JSON.stringify(pts);
    const el=document.createElement('div'); el.id='mesure';
    el.innerHTML=`
      <div class="m-haut"><b>${esc(o.titre||'Mesurer une zone')}</b><button class="lien" id="mFerme" style="margin:0">Fermer</button></div>
      <div class="m-carte" id="mCarte">
        <div class="m-tuiles"></div><svg class="m-dessin"></svg>
        <form class="m-cherche" id="mCherche"><input type="search" placeholder="Commune ou adresse" aria-label="Chercher une commune ou une adresse" enterkeyhint="search"><button class="btn sm">Aller</button><div class="m-res" hidden></div></form>
        <div class="m-outils"><button id="mPlus" aria-label="Rapprocher">+</button><button id="mMoins" aria-label="Éloigner">−</button>
          <button id="mGps" aria-label="Ma position"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg></button></div>
        <div class="m-info" id="mInfo" hidden></div>
        <div class="m-source">Photo © IGN</div>
      </div>
      <div class="m-bas">
        <div id="mRes" aria-live="polite"></div>
        <div class="row" style="margin-top:8px"><label for="mDens" style="margin:0;flex:1">Pieds par hectare</label><input id="mDens" type="number" inputmode="numeric" min="0" placeholder="ex. 3600" style="width:120px;padding:8px 10px"></div>
        <p class="small muted" id="mDepart" style="margin:4px 0 0">${num(DENSITE_DEF,0)} est un chiffre de départ : mettez celui de votre vigne si vous le connaissez.</p>
        <details class="plus" style="margin:0"><summary>Je ne connais pas ce nombre</summary>
          <div class="row"><div style="flex:1"><label style="margin-top:0">Entre les rangs (m)</label><input id="mEr" type="number" inputmode="decimal" step="0.01" min="0" placeholder="ex. 2.5"></div>
            <div style="flex:1"><label style="margin-top:0">Entre les pieds (m)</label><input id="mEp" type="number" inputmode="decimal" step="0.01" min="0" placeholder="ex. 1.1"></div></div></details>
        <div class="row" style="margin-top:8px"><button class="btn ghost sm" id="mAnnule" style="flex:1">Annuler le dernier geste</button><button class="btn ghost sm" id="mIci" style="flex:1" hidden>+ Coin ici (GPS)</button></div>
        <button class="btn" id="mOk" style="margin-top:8px" disabled>Utiliser cette mesure</button>
      </div>`;
    document.body.appendChild(el);
    const v=s=>el.querySelector(s), carte=v('#mCarte'), couche=v('.m-tuiles'), dessin=v('.m-dessin');
    let sure=!!o.densite;
    v('#mDens').value = o.densite || DENSITE_DEF;

    /* --- vue --- */
    const taille=()=>[carte.clientWidth, carte.clientHeight];
    const ech=()=>256*2**vue.z;
    const ecran=p=>{ const [x,y]=versCarte(p), [W,H]=taille(), e=ech(); return [(x-vue.x)*e+W/2, (y-vue.y)*e+H/2]; };
    const lieu=(sx,sy)=>{ const [W,H]=taille(), e=ech(); return versGeo(vue.x+(sx-W/2)/e, vue.y+(sy-H/2)/e); };
    const borner=()=>{ vue.z=Math.min(ZOOM_MAX,Math.max(ZOOM_MIN,vue.z)); vue.x=Math.min(1,Math.max(0,vue.x)); vue.y=Math.min(1,Math.max(0,vue.y)); };
    const centrer=(p,z)=>{ const [x,y]=versCarte(p); vue={x,y,z:z??vue.z}; borner(); rendreCarte(); };
    const cadrer=liste=>{
      const c=liste.map(versCarte), xs=c.map(a=>a[0]), ys=c.map(a=>a[1]), [W,H]=taille();
      const x0=Math.min(...xs), x1=Math.max(...xs), y0=Math.min(...ys), y1=Math.max(...ys);
      const z=Math.log2(Math.min(W*.7/256/Math.max(x1-x0,1e-9), H*.6/256/Math.max(y1-y0,1e-9)));
      vue={ x:(x0+x1)/2, y:(y0+y1)/2, z:Math.min(20,z) }; borner();
    };
    const zoomer=(dz,sx,sy)=>{       // garde sous le doigt l'endroit visé
      const [W,H]=taille(); sx??=W/2; sy??=H/2;
      const e0=ech(), x=vue.x+(sx-W/2)/e0, y=vue.y+(sy-H/2)/e0;
      vue.z+=dz; borner(); const e=ech(); vue.x=x-(sx-W/2)/e; vue.y=y-(sy-H/2)/e; borner(); rendreCarte();
    };

    /* --- photos --- */
    const tuiles=new Map(), ratees=new Set();
    function majTuiles(){
      const [W,H]=taille(), tz=Math.max(0,Math.min(ZOOM_PHOTO,Math.round(vue.z+(devicePixelRatio>1.5?.4:0)))), n=2**tz, e=ech()/n;
      const x0=Math.floor(vue.x*n-W/2/e), x1=Math.floor(vue.x*n+W/2/e), y0=Math.floor(vue.y*n-H/2/e), y1=Math.floor(vue.y*n+H/2/e);
      const voulues=new Set();
      for (let x=x0;x<=x1;x++) for (let y=y0;y<=y1;y++){
        if (x<0||y<0||x>=n||y>=n) continue;
        let z=tz, a=x, b=y;                                   // photo absente à ce zoom : on prend celle du dessus
        while (z>Math.max(0,tz-4) && ratees.has(`${z}/${a}/${b}`)){ z--; a>>=1; b>>=1; }
        voulues.add(`${z}/${a}/${b}`);
      }
      for (const k of voulues) if (!tuiles.has(k) && !ratees.has(k)){
        const [z,x,y]=k.split('/').map(Number), img=new Image();
        img.crossOrigin='anonymous'; img.alt=''; img.draggable=false; img.style.zIndex=z;
        img.onload=()=>{ img.ok=true; img.style.opacity=1; planifier(); };
        img.onerror=()=>{ img.remove(); tuiles.delete(k); ratees.add(k); planifier(); };
        img.src=TUILES(z,x,y); tuiles.set(k,img); couche.appendChild(img);
      }
      const pretes=[...voulues].every(k=>tuiles.get(k)?.ok||ratees.has(k));
      for (const [k,img] of tuiles){
        if (!voulues.has(k) && (pretes || !img.ok)){ img.onload=img.onerror=null; img.remove(); tuiles.delete(k); continue; }
        const [z,x,y]=k.split('/').map(Number), t=ech()/2**z;
        const gx=(x/2**z-vue.x)*ech()+W/2, gy=(y/2**z-vue.y)*ech()+H/2;
        img.style.transform=`translate(${gx}px,${gy}px)`; img.style.width=img.style.height=`${t+.6}px`;
      }
      const vide_=voulues.size && [...voulues].every(k=>ratees.has(k));
      const info=v('#mInfo'); info.hidden=!vide_;
      if (vide_) info.textContent = navigator.onLine ? "Pas de photo aérienne ici (la carte couvre la France)."
        : "Pas de réseau : la photo ne s'affiche pas. Vous pouvez quand même faire le tour à pied : touchez la cible, puis « + Coin ici » à chaque coin.";
    }

    /* --- dessin --- */
    const milieu=(a,b)=>{ const p=versCarte(a), q=versCarte(b); return versGeo((p[0]+q[0])/2,(p[1]+q[1])/2); };
    const nbCotes=()=>pts.length>2?pts.length:Math.max(0,pts.length-1);
    function poignees(){                                      // petits points au milieu des côtés, pour suivre une courbe
      if (pts.length<3) return [];
      return pts.map((p,i)=>{ const q=pts[(i+1)%pts.length], a=ecran(p), b=ecran(q); return Math.hypot(a[0]-b[0],a[1]-b[1])>70 ? {i, xy:ecran(milieu(p,q))} : null; }).filter(Boolean);
    }
    const trace=l=>l.map(p=>ecran(p).map(n=>n.toFixed(1)).join(',')).join(' ');
    function majDessin(){
      let h='';
      for (const a of o.voisines||[]){
        h+=`<polygon points="${trace(a.pts)}" class="d-contour"/>`;
        const e=a.pts.map(ecran), xs=e.map(c=>c[0]), ys=e.map(c=>c[1]);
        if (Math.max(...xs)-Math.min(...xs)>50) h+=`<text x="${(Math.min(...xs)+Math.max(...xs))/2}" y="${(Math.min(...ys)+Math.max(...ys))/2}" class="d-long">${esc(a.nom)}</text>`;
      }
      if (o.contour?.length>2) h+=`<polygon points="${trace(o.contour)}" class="d-contour"/>`;
      for (const z of o.faites||[]) if (z.length>2) h+=`<polygon points="${trace(z)}" class="d-faite"/>`;
      if (pts.length>2) h+=`<polygon points="${trace(pts)}" class="d-zone"/>`; else if (pts.length===2) h+=`<polyline points="${trace(pts)}" class="d-zone"/>`;
      if (gps){ const [x,y]=ecran(gps.p), mpp=40075016.7*Math.cos(gps.p[0]*Math.PI/180)/ech();
        h+=`<circle cx="${x}" cy="${y}" r="${Math.max(10,gps.prec/mpp)}" class="d-prec"/><circle cx="${x}" cy="${y}" r="7" class="d-moi"/>`; }
      for (let i=0;i<nbCotes();i++){ const a=pts[i], b=pts[(i+1)%pts.length], p=ecran(a), q=ecran(b);
        if (Math.hypot(p[0]-q[0],p[1]-q[1])>46) h+=`<text x="${(p[0]+q[0])/2}" y="${(p[1]+q[1])/2-11}" class="d-long">${num(longueurM(a,b),longueurM(a,b)<20?1:0)} m</text>`; }
      for (const m of poignees()) h+=`<circle cx="${m.xy[0]}" cy="${m.xy[1]}" r="5" class="d-mil"/>`;
      pts.forEach(p=>{ const [x,y]=ecran(p); h+=`<circle cx="${x}" cy="${y}" r="8" class="d-coin"/>`; });
      dessin.innerHTML=h;
    }
    const resultat=()=>{ const m2=surfaceM2(pts), densite=+v('#mDens').value||0; return { m2, densite, sure, pieds:Math.round(m2/10000*densite) }; };
    function majTexte(){
      const r=resultat(), n=pts.length, croise=n>3&&seCroise(pts);
      v('#mRes').innerHTML = croise ? `<span style="color:var(--ferie)">Les traits se croisent : touchez les coins dans l'ordre, en faisant le tour.</span>`
        : n>2 ? `<div class="row between"><b class="m-gros">${r.pieds?`≈ ${num(r.pieds,0)} pieds`:surfaceTexte(r.m2)}</b><span class="muted">${r.pieds?surfaceTexte(r.m2):''}</span></div>
            ${r.pieds&&o.gain?`<div style="margin:2px 0">${o.gain(r.pieds)}</div>`:''}
            <span class="small muted">${r.densite?'Glissez un point pour l\'ajuster, ou un petit point blanc pour suivre une courbe.':`Indiquez les pieds par hectare pour obtenir le nombre de pieds${o.sansPieds?' (facultatif)':''}.`}</span>`
        : n ? `Continuez le tour : encore ${3-n} coin${3-n>1?'s':''} au moins.`
        : vue.z<ZOOM_DESSIN ? 'Trouvez votre vigne : cherchez la commune, ou touchez la carte pour vous rapprocher.'
        : `Touchez les coins de la ${o.sansPieds?'parcelle':'zone'}, l'un après l'autre, en faisant le tour.`;
      v('#mDepart').hidden=sure;
      v('#mAnnule').disabled=!avant.length; v('#mIci').hidden=!gps;
      v('#mOk').disabled=n<3||croise||!(r.pieds||(o.sansPieds&&r.m2));
      v('#mOk').textContent=r.pieds&&n>2&&!croise?`${o.bouton||'Utiliser'} : ${num(r.pieds,0)} pieds`
        :o.sansPieds?(n>2&&!croise?`${o.bouton} : ${surfaceTexte(r.m2)}`:'Garder ce contour'):'Utiliser cette mesure';
    }
    let attente=0;
    const planifier=()=>{ attente ||= requestAnimationFrame(()=>{ attente=0; if (el.isConnected){ majTuiles(); majDessin(); majTexte(); } }); };
    const rendreCarte=planifier;

    /* --- gestes : toucher = ajouter un coin, glisser = déplacer, pincer = zoomer --- */
    const garder=()=>{ avant.push(JSON.stringify(pts)); if (avant.length>100) avant.shift(); };
    const doigts=new Map(); let prise=null, bouge=false, pince=null;
    const ici=e=>{ const r=carte.getBoundingClientRect(); return [e.clientX-r.left,e.clientY-r.top]; };
    const proche=(liste,[x,y],max)=>{ let m=null, d=max; liste.forEach((c,i)=>{ const k=Math.hypot(c[0]-x,c[1]-y); if (k<d){ d=k; m=i; } }); return m; };
    const ecartDoigts=()=>{ const [a,b]=[...doigts.values()]; return { d:Math.hypot(a[0]-b[0],a[1]-b[1]), m:[(a[0]+b[0])/2,(a[1]+b[1])/2] }; };
    const surBouton=e=>e.target.closest('.m-cherche,.m-outils');
    carte.addEventListener('pointerdown',e=>{
      if (surBouton(e)) return;
      document.activeElement?.blur?.(); v('.m-res').hidden=true;
      try{ carte.setPointerCapture(e.pointerId); }catch{}
      const p=ici(e); doigts.set(e.pointerId,p);
      if (doigts.size===1){
        bouge=false; prise=null;
        const c=proche(pts.map(ecran),p,22);
        if (c!=null){ const s=ecran(pts[c]); prise={ i:c, dx:s[0]-p[0], dy:s[1]-p[1], p }; }
        else { const m=poignees(), k=proche(m.map(a=>a.xy),p,18); if (k!=null) prise={ apres:m[k].i, dx:m[k].xy[0]-p[0], dy:m[k].xy[1]-p[1], p }; else prise={ fond:true, p }; }
      } else { bouge=true; prise={ fond:true, p }; pince=ecartDoigts(); }
    });
    carte.addEventListener('pointermove',e=>{
      if (!doigts.has(e.pointerId)) return;
      const p=ici(e), old=doigts.get(e.pointerId); doigts.set(e.pointerId,p);
      if (doigts.size>=2){
        const {d,m}=ecartDoigts();
        if (pince){ const s=ech(); vue.x-=(m[0]-pince.m[0])/s; vue.y-=(m[1]-pince.m[1])/s; if (d>10&&pince.d>10) zoomer(Math.log2(d/pince.d),...m); }
        pince={d,m}; suivre=false; return;
      }
      if (!prise) return;
      if (!bouge){
        if (Math.hypot(p[0]-prise.p[0],p[1]-prise.p[1])<8) return;
        bouge=true;
        if (!prise.fond) garder();
        if (prise.apres!=null){ prise.i=prise.apres+1; pts.splice(prise.i,0,[0,0]); }
      }
      if (prise.fond){ const s=ech(); vue.x-=(p[0]-old[0])/s; vue.y-=(p[1]-old[1])/s; borner(); suivre=false; }
      else pts[prise.i]=lieu(p[0]+prise.dx,p[1]+prise.dy);
      planifier();
    });
    const lever=e=>{
      if (!doigts.delete(e.pointerId)) return;
      pince=null;
      if (doigts.size) return;
      if (e.type==='pointerup' && !bouge && prise?.fond){
        if (vue.z<ZOOM_DESSIN) zoomer(Math.min(3,17-vue.z),...prise.p);      // trop loin pour viser un coin : on se rapproche
        else { garder(); pts.push(lieu(...prise.p)); planifier(); }
      }
      prise=null;
    };
    carte.addEventListener('pointerup',lever); carte.addEventListener('pointercancel',lever);
    carte.addEventListener('wheel',e=>{ e.preventDefault(); zoomer(-Math.sign(e.deltaY)*.5,...ici(e)); },{passive:false});
    v('#mPlus').onclick=()=>zoomer(1); v('#mMoins').onclick=()=>zoomer(-1);

    /* --- GPS --- */
    v('#mGps').onclick=()=>{
      if (!navigator.geolocation) return informer("Ce téléphone ne donne pas sa position.");
      suivre=true;
      if (gps && veille!=null) return centrer(gps.p,Math.max(vue.z,18));
      if (veille!=null) return;
      toast('Recherche de votre position…');
      const recue=({coords:c})=>{
        if (!el.isConnected) return;
        const premier=!gps; gps={ p:[c.latitude,c.longitude], prec:c.accuracy };
        if (suivre) centrer(gps.p, premier?Math.max(vue.z,18):vue.z); else planifier();
      };
      const echec=err=>{
        if (!el.isConnected) return;
        if (err.code===1) informer(aidePosition(), true);
        else informer("Position introuvable pour l'instant. Réessayez à ciel ouvert, ou cherchez votre commune en haut de la carte.");
      };
      veille=navigator.geolocation.watchPosition(recue, err=>{
        if (gps && err.code!==1) return;                        // perte passagère du signal
        navigator.geolocation.clearWatch(veille); veille=null; gps=null; planifier();
        // sur iPhone, le suivi peut être refusé alors qu'une demande simple passe : on essaie une fois
        if (err.code===1) navigator.geolocation.getCurrentPosition(recue, echec, {maximumAge:60000, timeout:15000});
        else echec(err);
      }, {enableHighAccuracy:true, maximumAge:2000, timeout:20000});
    };
    v('#mIci').onclick=()=>{
      if (!gps) return;
      garder(); pts.push([...gps.p]); planifier();
      toast(`Coin ajouté (précision ± ${num(gps.prec,0)} m)`);
    };

    /* --- recherche d'une commune (envoyée seulement quand on touche « Aller ») --- */
    v('#mCherche').onsubmit=async e=>{
      e.preventDefault();
      const q=v('#mCherche input').value.trim(), res=v('.m-res'); if (q.length<3) return;
      res.hidden=false; res.textContent='Recherche…';
      try{
        const r=await fetch(RECHERCHE(q),{credentials:'omit'}); if (!r.ok) throw 0;
        const f=(await r.json()).features||[];
        res.innerHTML=f.length?f.map((x,i)=>`<button type="button" data-i="${i}">${esc(x.properties.label)}<small>${esc(x.properties.context||'')}</small></button>`).join(''):'Aucun résultat.';
        res.querySelectorAll('[data-i]').forEach(b=>b.onclick=()=>{ const x=f[+b.dataset.i], [lo,la]=x.geometry.coordinates;
          res.hidden=true; suivre=false; document.activeElement?.blur?.(); centrer([la,lo], x.properties.type==='municipality'?15:17); });
      }catch{ res.textContent = navigator.onLine ? 'La recherche ne répond pas. Réessayez.' : 'Pas de réseau : la recherche ne marche pas.'; }
    };

    /* --- panneau du bas --- */
    v('#mDens').oninput=()=>{ sure=true; planifier(); };
    const ecarts=()=>{ const a=+v('#mEr').value, b=+v('#mEp').value; if (a>0&&b>0){ v('#mDens').value=Math.round(10000/(a*b)); sure=true; planifier(); } };
    v('#mEr').oninput=ecarts; v('#mEp').oninput=ecarts;
    v('#mAnnule').onclick=()=>{ if (avant.length){ pts=JSON.parse(avant.pop()); planifier(); } };

    /* --- ouverture et fermeture --- */
    const surReseau=()=>{ ratees.clear(); planifier(); };
    const taille_=new ResizeObserver(planifier); taille_.observe(carte);
    addEventListener('online',surReseau);
    const quitter=r=>{
      if (veille!=null) navigator.geolocation.clearWatch(veille);
      taille_.disconnect(); removeEventListener('online',surReseau);
      localStorage.setItem(VUE_CARTE,JSON.stringify(vue));
      el.remove(); fini(r);
    };
    v('#mFerme').onclick=async()=>{ if (JSON.stringify(pts)!==depart && pts.length && !await demander('Fermer sans garder cette mesure ?','Oui, fermer')) return; quitter(null); };
    v('#mOk').onclick=()=>{ const r=resultat(); quitter({ ...r, m2:Math.round(r.m2), pts:pts.map(p=>p.map(n=>+n.toFixed(7))) }); };

    const connus=[...pts, ...(o.contour||[])];
    if (!connus.length) connus.push(...(o.faites||[]).flat());
    if (connus.length) cadrer(connus);
    else { try{ vue=JSON.parse(localStorage.getItem(VUE_CARTE)); }catch{} if (!(vue?.z>0)) vue={ x:versCarte([46.6,2.5])[0], y:versCarte([46.6,2.5])[1], z:5.3 }; borner(); }
    planifier();
  });
}
