// Text pages: about and method, the offer for organisations, privacy and corrections.
const CONTACT = "hello@smaverk.com";

export function aboutHtml(meetings: number, kommuner: number): string {
  return `
<p class="sub">Talarlistan visar vad som sägs i Sveriges kommunfullmäktige. Du ser vem som talade, i vilken fråga och vad hen sa, med en tid som pekar in i kommunens egen inspelning.</p>
<p>Just nu finns ${meetings} möten från ${kommuner} kommuner. Fler kommuner läggs till varje vecka.</p>

<h2>Varifrån texten kommer</h2>
<p>Kommunerna sänder sina fullmäktigemöten på webben och sparar inspelningarna. Talarlistan hämtar ljudet och låter KB-Whisper, en svensk taligenkänningsmodell från Kungliga biblioteket, skriva ut det som sägs. Ingen människa har läst igenom texten.</p>

<h2>Varifrån namnen kommer</h2>
<p>Många kommuner har ett talarsystem: ordföranden ger ordet och namnet visas i sändningen. Talarlistan använder de namnen och tiderna och jämför dem med Valmyndighetens lista över ledamöter och ersättare. Där kommunen inte har något talarsystem står texten utan namn.</p>

<h2>Vad metoden inte klarar</h2>
<ul>
<li>Taligenkänningen hör ibland fel, särskilt på namn, ortnamn, siffror och när flera talar samtidigt.</li>
<li>Ett inlägg kan börja eller sluta några sekunder fel, och ordförandens ord hamnar ibland i talarens inlägg.</li>
<li>Talarlistan återger inte beslut. Vad fullmäktige beslutade står i kommunens protokoll.</li>
</ul>
<p>Lyssna därför på inspelningen innan du citerar någon. Hittar du ett fel, <a href="/integritet/#rattelse">skriv till oss</a> så rättar vi.</p>

<h2>Vad som inte publiceras</h2>
<p>Inlägg från allmänheten, till exempel vid allmänhetens frågestund, publiceras inte. Inte heller inlägg från personer som inte går att koppla till fullmäktige.</p>

<h2>Opartiskt</h2>
<p>Alla partier och talare behandlas lika. Talarlistan rangordnar inte politiker och tolkar inte vad de menar. Det som visas är vad som sades, i den ordning det sades.</p>

<h2>Rätten att återge</h2>
<p>Enligt 26 § upphovsrättslagen får var och en återge vad som sägs i kommunala församlingar. Talarlistan återger orden som text och länkar till kommunens egen inspelning.</p>

<h2>Vem står bakom</h2>
<p>Talarlistan görs av Småverk, en liten svensk studio. Kontakt: <a href="mailto:${CONTACT}">${CONTACT}</a>.</p>`;
}

export function offerHtml(api: string): string {
  return `
<p class="sub">Få veta när din fråga tas upp i ett kommunfullmäktige, med vad som sades och av vem.</p>
<p>Kommunerna fattar beslut som avgör om en vindkraftspark byggs, en skola läggs ner eller en upphandling blir av. Diskussionen syns först i fullmäktige, långt innan beslutet står i ett protokoll. Talarlistan bevakar debatterna åt dig.</p>
<ul class="offer">
<li><h3>Larm</h3><p>Ett mejl samma vecka som ditt ämne, ditt projekt eller din organisation nämns, med citat, talare och tid i inspelningen.</p></li>
<li><h3>Kommunrapport</h3><p>Hur politikerna i en kommun har talat om ditt ämne, parti för parti, med citat.</p></li>
<li><h3>Veckobrev</h3><p>Det viktigaste från veckans möten i de kommuner du väljer.</p></li>
</ul>
<h2>Vilka det är för</h2>
<p>Projektörer inom vindkraft, sol och energilager, företag som säljer till kommuner, intresseorganisationer och redaktioner som inte hinner följa varje möte.</p>
<h2>Pilot i vinter</h2>
<p>Vi tar in några organisationer i en kostnadsfri pilot under december och januari och sätter priset tillsammans med dem. Berätta vad ni vill bevaka.</p>
<form class="form" id="pilot" ${api ? `data-api="${api}"` : ""} method="post" action="${api ? api + "/pilot" : "mailto:" + CONTACT}">
<label>Namn<input name="name" autocomplete="name" required></label>
<label>Organisation<input name="org" autocomplete="organization" required></label>
<label>E-post<input name="email" type="email" autocomplete="email" required></label>
<label>Vad vill ni bevaka? <span class="hint">Ämnen, projekt, kommuner eller regioner.</span><textarea name="watch" rows="4" required></textarea></label>
<button class="btn" type="submit">Skicka</button>
<p class="small muted">Vi använder uppgifterna bara för att kontakta dig om piloten. Se <a href="/integritet/">integritet</a>.</p>
</form>
<p>Du kan också mejla <a href="mailto:${CONTACT}">${CONTACT}</a>.</p>
<script>
(function(){var f=document.getElementById("pilot");if(!f||!f.dataset.api)return;f.addEventListener("submit",function(e){e.preventDefault();var b=f.querySelector("button");b.disabled=true;b.textContent="Skickar …";
fetch(f.dataset.api+"/pilot",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(Object.fromEntries(new FormData(f)))}).then(function(r){if(!r.ok)throw 0;f.innerHTML='<p class="ok">Tack! Vi hör av oss inom två arbetsdagar.</p>';}).catch(function(){b.disabled=false;b.textContent="Skicka";alert("Det gick inte att skicka. Mejla ${CONTACT} i stället.");});});})();
</script>`;
}

export function privacyHtml(): string {
  return `
<h2>Vad vi publicerar</h2>
<p>Talarlistan publicerar vad förtroendevalda säger i kommunfullmäktiges offentliga sammanträden, med namn och parti. Uppgifterna kommer från kommunernas egna inspelningar och från Valmyndigheten. Inlägg från allmänheten publiceras inte.</p>

<h2 id="rattelse">Rättelser</h2>
<p>Har taligenkänningen hört fel, eller står fel namn vid ett inlägg? Skriv till <a href="mailto:${CONTACT}">${CONTACT}</a> och ange sidans adress och tiden i inspelningen. Vi rättar inom två arbetsdagar.</p>

<h2>Besöksstatistik</h2>
<p>Vi räknar sidvisningar utan kakor och utan att spara IP-adresser eller något som identifierar dig.</p>

<h2>Anmälan till bevakning</h2>
<p>Anmäler du dig till piloten sparar vi namn, organisation, e-post och vad du vill bevaka, bara för att kontakta dig om tjänsten. Vi raderar uppgifterna när du ber om det.</p>

<h2>Personuppgiftsansvarig</h2>
<p>Småverk. Kontakt: <a href="mailto:${CONTACT}">${CONTACT}</a>.</p>`;
}
