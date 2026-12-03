// Text pages: about and method, the offer for organisations, privacy and corrections.
import { dateSv } from "../lib/text";

export const CONTACT = "hello@smaverk.com";

export function aboutHtml(meetings: number, kommuner: number, windFetched: string | null): string {
  return `
<p class="sub">Talarlistan visar vad som sägs i Sveriges kommunfullmäktige. Du ser vem som talade, i vilken fråga och vad hen sa, med tiden där inlägget börjar i kommunens egen inspelning.</p>
<p>Just nu finns ${meetings} möten från ${kommuner} kommuner. Fler kommuner läggs till löpande.</p>

<h2>Varifrån texten kommer</h2>
<p>Kommunerna sänder sina fullmäktigemöten på webben och sparar inspelningarna. Talarlistan hämtar ljudet och skriver ut det som sägs med maskinell taligenkänning för svenska. Ingen människa har läst igenom texten.</p>

<h2 id="namn">Varifrån namnen kommer</h2>
<p>Många kommuner har ett talarsystem som visar namnet på den som har ordet i sändningen. Talarlistan använder de namnen och tiderna och jämför dem med Valmyndighetens lista över ledamöter och ersättare.</p>
<p>Där talarsystem saknas hämtas namnen från ordförandens ord när ordet lämnas över, som ”ordet går till Anna Andersson” eller ”Per Persson, varsågod”. När vi prövade det på möten som också har talarsystem stämde nio av tio namn. Är det osäkert vem som talar står inlägget utan namn.</p>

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

<h2>Andra källor</h2>
<p>Ledamöter och ersättare kommer från Valmyndigheten. Vindkraftsprojekten kommer från <a href="https://vbk.lansstyrelsen.se/">Vindbrukskollen</a>, Länsstyrelsernas öppna data${windFetched ? `, hämtade ${dateSv(windFetched)}` : ""}.</p>

<h2>Rätten att återge</h2>
<p>Enligt 26 § upphovsrättslagen får var och en återge vad som sägs i kommunala församlingar. Talarlistan återger orden som text och länkar till kommunens egen inspelning.</p>

<h2>Vem står bakom</h2>
<p>Talarlistan görs av Småverk, en liten svensk studio. Kontakt: <a href="mailto:${CONTACT}">${CONTACT}</a>.</p>`;
}

/** The whole /bevakning/ page body: the pitch and a real example as the email it would be, then how it works and the form. */
export function offerBody(api: string, mail: string): string {
  return `<div class="wrap">
<section class="pitch">
<div>
<p class="kicker">Bevakning för organisationer</p>
<h1>Få veta när din fråga tas upp i fullmäktige</h1>
<p class="lead">Ett mejl när ditt ämne, ditt projekt eller din organisation nämns i ett kommunfullmäktige, med vad som sades och av vem.</p>
<a class="btn" href="#pilot">Anmäl intresse för piloten</a>
<p class="fine">Gratis i december och januari, utan bindning.</p>
</div>
${mail}
</section>

<section class="section read">
<h2>Så fungerar det</h2>
<ol class="steps">
<li>Vi skriver ut varje fullmäktigemöte i de kommuner du följer.</li>
<li>När ditt ämne, ditt projekt eller din organisation nämns hittar vi inläggen.</li>
<li>Du får ett mejl med vem som sa vad, partiet och tiden i kommunens inspelning.</li>
</ol>
<p>Kommunerna avgör mycket som organisationer behöver veta i tid: om vindkraftsparken får kommunens tillstyrkan, om skolan läggs ner, om upphandlingen blir av. I fullmäktige hörs hur partierna resonerar, ofta innan frågan avgörs.</p>
</section>

<section class="section">
<h2>Vad du kan få</h2>
<ul class="offer">
<li><h3>Larm</h3><p>Ett mejl när ditt ämne, ditt projekt eller din organisation nämns, med citat, talare och tid i inspelningen.</p></li>
<li><h3>Kommunrapport</h3><p>Hur politikerna i en kommun har talat om ditt ämne, parti för parti, med citat.</p></li>
<li><h3>Veckobrev</h3><p>Det viktigaste från veckans möten i de kommuner du väljer.</p></li>
</ul>
</section>

<section class="section read">
<h2>Piloten i vinter</h2>
<ul>
<li><strong>Pris:</strong> gratis i december och januari, utan bindning. Priset därefter sätter vi tillsammans med dem som är med.</li>
<li><strong>Kommuner:</strong> alla som sänder sina fullmäktigemöten på webben. Saknas en kommun ni vill följa lägger vi till den om inspelningarna går att hämta.</li>
<li><strong>Hur snabbt:</strong> inom en vecka efter mötet.</li>
<li><strong>Vilka det är för:</strong> projektörer inom vindkraft, sol och energilager, företag som säljer till kommuner, intresseorganisationer och redaktioner som inte hinner följa varje möte.</li>
</ul>
</section>

<section class="section read">
<h2 id="anmalan">Anmäl intresse</h2>
<p>Berätta vad ni vill bevaka, så hör vi av oss inom två arbetsdagar.</p>
<form class="form" id="pilot" novalidate ${api ? `data-api="${api}"` : ""} data-contact="${CONTACT}" method="post" action="${api ? api + "/pilot" : "mailto:" + CONTACT}">
<div class="field">
<label for="f-name">Namn</label>
<input id="f-name" name="name" autocomplete="name" required aria-describedby="e-name">
<p class="err" id="e-name" aria-live="polite"></p>
</div>
<div class="field">
<label for="f-org">Organisation</label>
<input id="f-org" name="org" autocomplete="organization" required aria-describedby="e-org">
<p class="err" id="e-org" aria-live="polite"></p>
</div>
<div class="field">
<label for="f-email">E-post</label>
<input id="f-email" name="email" type="email" autocomplete="email" inputmode="email" required aria-describedby="e-email">
<p class="err" id="e-email" aria-live="polite"></p>
</div>
<div class="field">
<label for="f-watch">Vad vill ni bevaka? <span class="hint">Ämnen, projekt, kommuner eller regioner.</span></label>
<textarea id="f-watch" name="watch" rows="4" required aria-describedby="e-watch"></textarea>
<p class="err" id="e-watch" aria-live="polite"></p>
</div>
<button class="btn" type="submit">Anmäl intresse</button>
<p class="status" id="pilot-status" role="status" aria-live="polite"></p>
<p class="small muted">Vi använder uppgifterna bara för att kontakta dig om piloten. Se <a href="/integritet/">integritet</a>.</p>
</form>
<p>Du kan också mejla <a href="mailto:${CONTACT}">${CONTACT}</a>.</p>
</section>
</div>`;
}

export function privacyHtml(): string {
  return `
<h2>Vad vi publicerar</h2>
<p>Talarlistan publicerar vad förtroendevalda säger i kommunfullmäktiges offentliga sammanträden, med namn och parti. Uppgifterna kommer från kommunernas egna inspelningar och från Valmyndigheten. Inlägg från allmänheten publiceras inte.</p>
<p>Vi behandlar uppgifterna med stöd av berättigat intresse (artikel 6.1 f i dataskyddsförordningen): att göra den offentliga debatten i kommunerna sökbar. De politiska åsikter som syns har de förtroendevalda själva gjort offentliga i ett offentligt sammanträde (artikel 9.2 e). Du kan invända mot behandlingen genom att skriva till oss, och du kan klaga hos Integritetsskyddsmyndigheten.</p>

<h2 id="rattelse">Rättelser</h2>
<p>Har taligenkänningen hört fel, eller står fel namn vid ett inlägg? Skriv till <a href="mailto:${CONTACT}">${CONTACT}</a> och ange sidans adress och tiden i inspelningen. Vi rättar inom två arbetsdagar.</p>

<h2>Besöksstatistik</h2>
<p>Vi räknar sidvisningar per dag, sida, land och hänvisande webbplats. Vi använder inga kakor och sparar inte IP-adresser eller något annat som identifierar dig.</p>

<h2>Anmälan till bevakning</h2>
<p>Anmäler du dig till piloten sparar vi namn, organisation, e-post och vad du vill bevaka, bara för att kontakta dig om tjänsten. Vi raderar uppgifterna när du ber om det, och senast tolv månader efter vår senaste kontakt om du inte blir kund.</p>

<h2>Personuppgiftsansvarig</h2>
<p>Småverk. Kontakt: <a href="mailto:${CONTACT}">${CONTACT}</a>.</p>`;
}
