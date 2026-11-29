# Fiks: «Lås opp»-knappen på låseskjermen

Gjelder skjermen «Homelab er låst» (Face ID-låsen ved oppstart).

## Feil
1. Bare teksten/ikonet reagerer på trykk. Resten av pillen gjør ingenting.
2. Feil farge: knappen er lys rosa (`#f3e1da`-aktig) med hvit tekst. Det ser deaktivert ut, og kontrasten er for lav.

## Riktig
- **Farge:** samme røde aksent som låseikonet over (`#b23a2b`). Hvit tekst og hvitt Face ID-ikon. Ingen opasitet på knappen.
- **Trykket tilstand:** litt mørkere rød (`#9a3124`) eller `scale(0.98)`. Ikke lys rosa.
- **Deaktivert** (mens Face ID-dialogen er åpen): rød med `opacity: .6`. Aldri lys rosa med hvit tekst.
- **Treffflate:** hele pillen (full bredde, høyde 56 pt, radius 28) er knappen.

## Plattform
- **iOS (SwiftUI):** labelen må fylle knappen, ikke bare ligge oppå.
  ```swift
  Button(action: unlock) {
      Label("Lås opp", systemImage: "faceid")
          .font(.headline)
          .frame(maxWidth: .infinity, minHeight: 56)
          .contentShape(Capsule())
  }
  .buttonStyle(.plain)
  .foregroundStyle(.white)
  .background(Capsule().fill(Color(hex: 0xB23A2B)))
  ```
  Ikke bruk `.borderedProminent` med `.tint` hvis den gir lys tone. Ikke `.disabled(true)` som standardtilstand. Sjekk at `isUnlocking`/`biometryAvailable` ikke står feil ved oppstart (det gir den blasse fargen).
- **Android (Compose):** `Button(modifier = Modifier.fillMaxWidth().height(56.dp), colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFB23A2B), contentColor = Color.White))`. Ingen `clickable` bare på `Text`.
- **Web/PWA:** `<button>` med `width:100%`, `background:#b23a2b`, `color:#fff`. Ikon og tekst får `pointer-events:none`, så klikket alltid treffer knappen.

## Test
- Trykk på venstre og høyre ende av pillen → Face ID starter.
- Knappen er tydelig rød ved oppstart, også i mørk modus.
