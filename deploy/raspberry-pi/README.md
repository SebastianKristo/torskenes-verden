# Søkeskjerm for Verksted på Raspberry Pi

En Raspberry Pi med skjerm, tastatur og mus ved hylla. Den starter rett i søket i fullskjerm: skriv det du leter etter, så ser du hvor delen ligger. Enter lyser opp skuffen når LED-ene er satt opp.

Pi-en er en tynn klient. Databasen ligger på serveren (samme deler som i web og appene), og Pi-en lagrer ingenting utenom innloggingen.

## Det trengs

- **Raspberry Pi 3** (eller nyere) med strømforsyning på 2,5 A og et minnekort på minst 8 GB.
- **Skjerm** med HDMI, og et **USB-tastatur og en mus**.
- **Raspberry Pi OS Lite** (Bookworm eller nyere, 32- eller 64-bit). Skrivebordet trengs ikke.
- Pi-en må være på **samme nett som serveren** (kablet nett eller WiFi).

## Oppsett

1. **Lag minnekortet** med Raspberry Pi Imager: velg «Raspberry Pi OS Lite». Under innstillingene i Imager setter du vertsnavn (f.eks. `verksted`), bruker og passord, WiFi og landet NO, og slår på SSH.
2. **Start Pi-en** og logg inn (på skjermen eller med `ssh <bruker>@verksted.local`).
3. **Hent oppsettet og kjør det.** Bruk serverens adresse på hjemmenettet, den samme du bruker i nettleseren hjemme:
   ```bash
   sudo apt-get install -y git
   git clone --depth 1 https://github.com/SebastianKristo/torskenes-verden.git
   cd torskenes-verden/deploy/raspberry-pi
   sudo ./installer.sh http://192.168.1.10:3000
   ```
   Lyst tema: `sudo ./installer.sh http://192.168.1.10:3000 lys`.
   Har du ikke tilgang til repoet på Pi-en, kopier `installer.sh` over med `scp` i stedet.
4. **Logg inn på skjermen** med brukernavnet og passordet ditt. Pi-en huskes som pålitelig enhet («Husk enheten»), så den holder seg innlogget så lenge den står på hjemmenettet.

Første oppstart tar et halvt minutt. Etterpå starter skjermen av seg selv hver gang Pi-en får strøm.

## Bruk

| Tast | Hva |
|---|---|
| Skriv | Søker mens du skriver (navn, verdi, kategori, etikett) |
| Pil opp/ned, Page Up/Down | Velg i trefflista |
| Enter | Lys opp skuffen til den valgte delen |
| Esc | Tøm søket og slå av lyset |

Klikk på et treff velger det, og et klikk til lyser opp skuffen. Til høyre ser du plasseringen i stor skrift, antall, bildet og tegningen av skapet med skuffen uthevet. Står skjermen urørt i 5 minutter, tømmes søket.

Siden er `/verksted/sok` på serveren, så den virker også i en vanlig nettleser.

## Sikkerhet

- Bruk **serverens lokale adresse**, ikke internettadressen. Bare da regnes Pi-en som pålitelig enhet (enhetscookie **og** lokal adresse). Fra internett må passordet tastes inn på nytt etter 30 dager.
- Alt er per bruker. Pi-en viser delene til den som logget inn.
- Ingen passord eller nøkler lagres i oppsettet. `/etc/verksted-sok.env` har bare adressen.

## Feilsøking

- **Svart skjerm eller ingen bilde:** `journalctl -u verksted-sok -f` viser loggen.
- **Bytte adresse:** kjør `sudo ./installer.sh <ny adresse>` på nytt, eller endre `/etc/verksted-sok.env` og kjør `sudo systemctl restart verksted-sok`.
- **Logge inn som en annen:** trykk Ctrl+Alt+F2 for en konsoll, eller koble til med SSH, og kjør `rm -rf ~/.config/chromium && sudo systemctl restart verksted-sok`.
- **Feil tastaturoppsett:** endre `XKB_DEFAULT_LAYOUT` i `/etc/verksted-sok.env` (standard `no`).
- **Fjerne kiosken:** `sudo ./installer.sh --fjern`.
