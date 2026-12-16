# Relatório: ambiente containerizado e motores de áudio nativos

Complementa `implementation-report.md` (que descreve S01–S60/B01–B08 e está **desatualizado** nas seções 1, 5 e 8
em relação a este documento). Todos os commits são locais; não houve push, tag, PR, release nem publicação.
Estados usados: **IMPLEMENTADO** (código escrito), **TESTADO** (testes automáticos executados, resultado
registrado), **COMPILADO** (build concluído), **VALIDADO** (verificado em dispositivo/ambiente real),
**BLOQUEADO** (impossível aqui, motivo registrado).

## 1. Confirmação sobre o host

Nenhum toolchain foi instalado no host: sem Rust/Cargo, JDK, Gradle, Android SDK, bibliotecas do Tauri nem Node.
Foram usados apenas Docker 29.10.0 + Compose e o `bun` que já existia (orquestração dos scripts; todos os gates
também rodam dentro do contêiner `frontend`). Nenhuma alteração global de SO, nenhum contêiner privilegiado,
nenhum socket do Docker montado, nenhuma credencial em imagem ou repositório.

## 2. Arquitetura Docker

`compose.yaml` com perfis `frontend`, `linux`, `android`, `ios`, `integration`. Serviços rodam com
`HOST_UID:HOST_GID`, `cap_drop: [ALL]`; volumes nomeados para caches (Bun, Cargo, Cargo target, Gradle).
`no-new-privileges` e `init` ficaram de fora porque quebram `exec` com o Docker snap deste host (AppArmor).

| Serviço           | Imagem / base                                                               | Tamanho | Estado                                             |
| ----------------- | --------------------------------------------------------------------------- | ------- | -------------------------------------------------- |
| `frontend`        | Playwright v1.56.1-noble + Bun 1.4.5                                        | 2,79 GB | COMPILADO; TESTADO                                 |
| `linux-builder`   | Ubuntu 22.04 (glibc 2.35), Rust 1.92.0 (rustup verificado por SHA), Tauri 2 | 1,76 GB | COMPILADO; TESTADO                                 |
| `android-builder` | Temurin 21.0.5 + cmdline-tools 11076708 (SHA-256 fixado), SDK 36            | —       | IMPLEMENTADO; **BLOQUEADO**: imagem não construída |
| `kotlin-jvm`      | `gradle:8.14.3-jdk21` (JVM puro)                                            | 794 MB  | TESTADO                                            |
| `swift-core`      | `swift:6.1-jammy`                                                           | 3,52 GB | TESTADO                                            |
| `navidrome`       | `deluan/navidrome:0.58.5`, só `expose`, somente leitura, sem telemetria     | 263 MB  | TESTADO                                            |
| `music-seed`      | gera 5 faixas MP3 fictícias, sem rede                                       | —       | TESTADO                                            |

**Android bloqueado por licença:** o Dockerfile só constrói com `--build-arg ANDROID_SDK_LICENSE=accepted`. Aceitar
a licença do Android SDK é decisão sua; não foi aceita em seu nome. Para liberar:
`ANDROID_SDK_LICENSE=accepted docker compose --profile android build android-builder`.

Comandos (host precisa só de Docker): `bun run docker:{setup,lint,typecheck,test,properties,e2e,integration,audit,coverage,rust-test,rust-audit,linux,swift-core,kotlin-queue,kotlin-test,android,artifacts,check,clean}`
(equivalente a `sh docker/scripts/dev.sh <tarefa>`). `clean` só remove contêineres, redes e volumes deste projeto.

Tempos medidos: build da imagem frontend 122 s (primeira vez); imagem linux ≈ 3 min; primeira compilação Tauri
completa com motor de áudio **7 min 22 s**; reempacotamento incremental (cache quente) **1 min 45 s**.

## 3. Testes (todos em contêiner, salvo onde indicado)

| Suíte                                                                                                                                 | Resultado                                            | Estado  |
| ------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- | ------- |
| Vitest (TS: domínio, API, offline, UI, adaptadores)                                                                                   | **786 testes**, 0 falhas                             | TESTADO |
| Playwright E2E (Chromium do contêiner)                                                                                                | 12/12                                                | TESTADO |
| Navidrome 0.58.5 real (auth, navegação, estrelas, playlists, stream+Range, transcodificação, download, scrobble, fila offline→online) | **12/12**                                            | TESTADO |
| Rust (`cargo test --lib`): fila 25, engine 13, saída 4                                                                                | **42/42**; `cargo fmt` e `clippy -D warnings` limpos | TESTADO |
| Kotlin `PlaybackQueue` (JUnit, JVM puro, sem Android SDK)                                                                             | **16/16**                                            | TESTADO |
| Swift `PlaybackQueue` (XCTest, Linux)                                                                                                 | **16/16**                                            | TESTADO |

Cobertura TS (v8): instruções 89,29 %, ramos 81,44 %, funções 88,33 %, linhas 93,12 % (antes 89,69/81,81/88,66/93,51:
caiu levemente porque `main.tsx` e a ponte Tauri/Capacitor só são exercitadas em runtime nativo). Não há medição de
cobertura para Rust/Kotlin/Swift.

Os testes Rust da saída de áudio não abrem dispositivo de som (o contêiner não tem): validam decodificação WAV,
leitura de arquivo e que a ausência de dispositivo vira erro, não travamento.

## 4. Motores de áudio

| Plataforma | Implementação                                                                                                                                                                                                            | Estado                                                                                                                                          |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Desktop    | `queue.rs`, `engine.rs`, `output.rs` (rodio em thread própria), `commands.rs` (16 comandos + evento `audio://state`), `NativeAudioEngine` em TS ligado em `main.tsx`                                                     | IMPLEMENTADO, TESTADO (lógica), COMPILADO (AppImage/DEB). **Não validado**: nunca tocou áudio em dispositivo de som real nem com WebView aberta |
| Android    | `PlaybackQueue.kt`, `PlayerController.kt` (Media3 ExoPlayer), `MuriPlaybackService.kt` (foreground service, MediaSession, foco de áudio, pausa ao desconectar Bluetooth/fones), `MuriAudioPlugin.kt`, manifesto e Gradle | IMPLEMENTADO; fila TESTADA em JVM. Media3/serviço/plugin **não compilados** (BLOQUEADO pela licença do SDK)                                     |
| iOS        | `PlaybackQueue.swift`, `PlayerController.swift` (AVPlayer, AVAudioSession, interrupções, mudança de rota, comandos remotos, Now Playing), `MuriAudioPlugin.swift`, `UIBackgroundModes=audio`, `pbxproj`                  | IMPLEMENTADO; fila TESTADA no Linux. O resto **não compilado** (exige macOS/Xcode)                                                              |

O contrato é o mesmo nas três: o motor nativo é a autoridade da fila, o JS espelha pelo contador `revision`
(`packages/audio/src/native-engine.ts`). Rust, Kotlin e Swift usam o mesmo mulberry32 do TypeScript; um teste em cada
linguagem fixa a sequência. O adaptador TS decide a fonte de cada faixa (arquivo baixado → URL de stream efêmera) e
falha em vez de pular faixa em silêncio.

Limitações do desktop: fontes remotas são baixadas inteiras em memória (limite de 512 MiB) antes de tocar, sem
streaming progressivo nem gapless; decodificam MP3, FLAC, Ogg Vorbis e WAV. AAC/Opus **não** são suportados porque o
único decodificador Rust disponível (Symphonia) é MPL-2.0. A saída usa ALSA/WASAPI/CoreAudio via `cpal`.

Não existe ainda: gravação de scrobble offline a partir da reprodução (`SyncService.recordScrobble` sem chamador),
persistência da fila feita pelo lado nativo (hoje o JS persiste e restaura via `load`), teclas de mídia/MPRIS no
desktop, Android Auto.

## 5. Artefatos (Linux, imagem Ubuntu 22.04)

| Arquivo                           | Tamanho  | SHA-256                                                            |
| --------------------------------- | -------- | ------------------------------------------------------------------ |
| `Muri Music_0.1.0_amd64.AppImage` | 80,1 MiB | `b59a3e41539baf2718f4db80a067028374a2101e8627b8ffff8d4d64f7b1f652` |
| `Muri Music_0.1.0_amd64.deb`      | 3,7 MiB  | `d7f2fe6c05c2f6fadd070d3433e3f045ecb4383df524b929ca352fc134406c7b` |

Símbolo glibc mais novo no binário: 2.34 (compatível com Ubuntu ≥ 22.04). COMPILADO; **não executado** (sem display
no ambiente). Em `dist-artifacts/linux/` (ignorado pelo Git) com `manifest.json` e `SHA256SUMS`. Android: nenhum
APK. iOS: nenhum IPA. Windows: nenhum instalador. Ver `cross-platform-builds.md`.

## 6. Segurança e licenças

- `bun audit`: sem vulnerabilidades. `audit:security`: aprovado (303 arquivos varridos). `audit:licenses`: todas
  permissivas, com a exceção de ferramenta de build `lightningcss` (MPL-2.0).
- Crates Rust: 441, checadas por licença (`bun run docker:rust-audit`) contra a lista permissiva + `Unicode-3.0`.
  **MPL-2.0 inevitável via Tauri 2:** `option-ext`, `cssparser`, `cssparser-macros`, `dtoa-short`, `selectors`
  (sem modificação). Decisão do proprietário se licenças estritamente permissivas forem exigidas.
- **Não executado:** `cargo audit`/`cargo deny` (avisos de vulnerabilidade de crates), varredura de CVEs das imagens
  Docker (Trivy/Grype), SBOM formal. Pendências reais.
- Navidrome de teste: sem porta publicada, credencial de teste explícita (`muri-test`), dados em volume isolado.

## 7. Commits desde `1f00ca8`

| Hash      | Mensagem                                                          |
| --------- | ----------------------------------------------------------------- |
| `f6d0462` | chore(desktop): containerize linux build and lock rust toolchain  |
| `1d45071` | chore(quality): record containerized linux build in report        |
| `d1b655d` | chore(docker): add reproducible frontend environment              |
| `46dad01` | chore(docker): configure linux build environment                  |
| `a1853de` | chore(docker): configure android build environment                |
| `a68afc5` | chore(docker): add isolated navidrome test service                |
| `c0a82f3` | chore(tooling): add containerized development commands            |
| `55808fc` | feat(audio): implement desktop native playback                    |
| `3efeaf1` | feat(audio): integrate native engine adapter with the desktop app |
| `973f742` | feat(audio): implement android native playback                    |
| `8b80acd` | feat(audio): implement ios native playback                        |
| `69040ee` | chore(ci): prepare cross-platform build workflows                 |

Não foram criados `fix(audio): handle native playback interruptions` nem `refactor(audio): consolidate platform
adapter contracts`: o tratamento de interrupções foi escrito junto dos motores (Android: foco de áudio + noisy;
iOS: `interruptionNotification`/`routeChange`) e o contrato único já nasceu em `NativeAudioEngine`.

## 8. Como validar fisicamente

- **Linux:** `sudo apt install ./Muri\ Music_0.1.0_amd64.deb`, abrir, logar num Navidrome, tocar faixa MP3/FLAC,
  pausar, buscar, próxima/anterior, shuffle/repeat, fechar e reabrir (fila restaurada pausada).
- **Android:** aceitar a licença, `bun run docker:android`, instalar o APK debug; testar bloqueio de tela, chamada,
  desconectar Bluetooth, controles da notificação, modo avião com faixas baixadas.
- **iOS:** ver `cross-platform-builds.md` (IPA não assinado + AltStore Classic).
- **Windows:** ver `cross-platform-builds.md`.

## 9. Pendências

1. Aceitar a licença do SDK e construir a imagem Android (compila Media3/plugin, roda Lint, gera APK).
2. Compilar e testar o iOS num Mac (Swift não compilado: AVFoundation, Capacitor, `pbxproj` editado à mão).
3. Executar o build Windows em máquina Windows.
4. Validar áudio real no desktop, em ao menos Linux e Windows.
5. `cargo audit`, varredura de imagens, SBOM.
6. Scrobble offline ligado à reprodução; persistência nativa da fila; streaming progressivo no desktop.
