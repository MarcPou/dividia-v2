# Dividia v2 — versió compartida amb Supabase

La **v2** és la versió per provar i compartir amb altres usuaris: grups
compartits entre dispositius, un únic enllaç d'invitació per grup (per
WhatsApp) i cada persona identificada com a «jo» al seu mòbil.

La **v1** (`dividia.marc-pou.workers.dev`) no es toca: continua sent la
versió local d'un sol dispositiu, utilitzable encara que la base de dades
gratuïta de Supabase es pausi per falta d'ús. Les dades de la v1 i la v2
no se sincronitzen entre elles.

- Projecte Supabase: `https://pdqkfoajhlqzyliiaipc.supabase.co`
- Adreça prevista de la v2: `https://dividia-v2.marc-pou.workers.dev`
- Cost: 0 € (Cloudflare Workers + Supabase gratuïts)

## Posada en marxa (passos de Marc, una sola vegada)

### 1. Crear les taules a Supabase

1. Entra a [supabase.com](https://supabase.com) → el teu projecte.
2. Menú lateral: **SQL Editor** → **New query**.
3. Obre el fitxer `supabase/schema.sql` d'aquest projecte, copia'n **tot**
   el contingut, enganxa'l a l'editor i clica **Run**.
4. Ha de dir que ha anat bé (sense errors). El fitxer es pot executar més
   d'una vegada: no esborra dades.

Això crea les taules (perfils, grups, membres, despeses, compartidors,
liquidacions), activa la seguretat per files (RLS: només els membres d'un
grup veuen les seves dades) i les funcions per crear grups, unir-s'hi amb
l'enllaç d'invitació i reclamar el nom.

### 2. Activar l'entrada de convidat

1. A Supabase: **Authentication** → **Sign In / Providers**.
2. Activa **Anonymous sign-ins** i desa.

Sense això, ningú no pot entrar: la v2 entra com a convidat en cada
dispositiu, sense compte ni contrasenya.

### 3. Configurar les adreces de retorn del correu

Perquè l'enllaç màgic del correu (desar el compte / entrar des d'un altre
mòbil) torni a la v2:

1. A Supabase: **Authentication** → **URL Configuration**.
2. **Site URL**: `https://dividia-v2.marc-pou.workers.dev`
3. **Redirect URLs**: afegeix `https://dividia-v2.marc-pou.workers.dev/**`
   (i, si vols provar en local, `http://localhost:5173/**`).

### 4. Publicar la v2 a Cloudflare (projecte separat de la v1)

Igual que vas fer amb la v1, però amb repositori i projecte nous, perquè
la v1 quedi intacta:

1. Crea un repositori privat nou a GitHub, per exemple `dividia-v2`
   (sense README ni .gitignore), i puja-hi el contingut d'aquesta carpeta
   (descomprimint el zip; no pugis `node_modules` ni `dist`).
   - Alternativa: branca `v2` al repositori `dividia` existent. El
     repositori separat és més net mentre aprens.
2. A Cloudflare: **Workers & Pages** → **Create application** →
   importa el repositori `dividia-v2` des de la llista autoritzada de
   GitHub (no l'opció d'URL pública: el repositori pot continuar privat).
3. Valors de desplegament:
   - Project name: `dividia-v2`
   - Build command: `npm run build`
   - Deploy command: `npx wrangler deploy`
4. **Deploy**. L'adreça serà `https://dividia-v2.marc-pou.workers.dev`.

La configuració de Supabase ja va dins el codi (`.env.production` amb
l'URL i la clau *publishable*, que és pública per disseny). No cal posar
cap variable a Cloudflare. **Mai** hi posis la clau `service_role` ni la
contrasenya de la base de dades.

### 5. Prova amb dos dispositius

1. Obre `https://dividia-v2.marc-pou.workers.dev` al teu iPhone (Safari),
   crea un grup amb el teu nom i afegeix un membre pel nom (per exemple,
   la persona amb qui ho provaràs).
2. Dins el grup: **Convida i membres** → **Comparteix per WhatsApp** i
   envia l'enllaç a aquesta persona.
3. Al seu mòbil, en obrir l'enllaç, triarà «Sóc …» (el nom que li has
   posat) o s'hi afegirà amb el seu nom. Entrarà directament al grup,
   sense compte.
4. Afegiu una despesa des de cada mòbil: l'altre l'ha de veure sense
   recarregar (temps real; si no, en tornar a la pestanya es refresca).
   Els saldos es veuen des del punt de vista de cadascú: a tu «Et deu»,
   a l'altre «Deus».
5. Opcional: afegiu la v2 a la pantalla d'inici (Compartir → Afegir a la
   pantalla d'inici) com una app més, separada de la v1.

## Com funciona

- **Identitat**: cada dispositiu entra com a convidat (sessió anònima de
  Supabase) i queda com a «jo». A la pestanya Amics pots **desar el
  compte amb el teu correu**: t'arriba un enllaç màgic i la mateixa
  identitat queda recuperable en un altre mòbil. Sense desar-lo, si
  canvies de mòbil o esborres les dades del navegador, perds l'accés als
  grups com a convidat (les despeses hi continuen, però no hi pots
  tornar a entrar com a tu).
- **Invitació**: un sol enllaç per grup, amb un token aleatori llarg.
  Qui el té pot entrar al grup i reclamar un nom encara sense reclamar
  o afegir-s'hi. Qui ha creat el grup el pot **regenerar** des de
  «Convida i membres»: l'enllaç antic deixa de funcionar a l'instant.
  No comparteixis l'enllaç fora del grup.
- **Amics**: es deriven de les persones amb qui comparteixes grups, amb
  el saldo directe amb tu a tots els grups.
- **Si Supabase es pausa** (pla gratuït, una setmana sense ús): la v2
  mostra l'última còpia desada en cada dispositiu, en **mode lectura**
  amb un avís clar. No es poden afegir ni canviar dades fins que
  reactivis el projecte a Supabase (**Resume project** al tauler; les
  dades no es perden). Mentrestant, la v1 continua funcionant.
- **Seguretat**: totes les taules tenen RLS; només els membres d'un grup
  en veuen i en canvien les dades. Crear grups, unir-s'hi i reclamar
  noms passa per funcions del servidor que comproven el token exacte
  (no es poden enumerar grups). Només qui ha creat un grup en pot
  canviar les dades, regenerar la invitació o eliminar-lo.

## Desenvolupament local

```bash
npm install
npm run dev     # http://localhost:5173
npm run build   # comprovació de tipus + build a dist/
```

Variables (vegeu `.env.example`): `VITE_SUPABASE_URL` i
`VITE_SUPABASE_PUBLISHABLE_KEY`. En local, cal que el pas 1 (SQL) i el
pas 2 (entrada anònima) estiguin fets, perquè l'app parla amb el mateix
projecte Supabase.

## Estructura

- `src/App.tsx` — interfície (mateixes pantalles que la v1, en català)
- `src/data/remote.ts` — capa de dades Supabase (identitat, grups,
  invitacions, sincronització)
- `src/data/types.ts`, `src/lib/calc.ts`, `src/lib/export.ts` — model,
  càlculs de saldos i exportació (compartits amb la v1)
- `supabase/schema.sql` — taules, RLS i funcions del servidor
- `wrangler.toml` — desplegament Cloudflare Workers (`dividia-v2`)
