# Relatório consolidado de implementação — Muri Music

Gerado no commit `c963245` (S60); atualizado após `f6d0462` (build Linux em Docker). Todos os commits são locais. O B08 (este relatório) é o commit seguinte.
**Atualização de 16/12:** o estado dos motores nativos, do ambiente Docker, dos builds e dos testes está em `containerized-native-report.md`, que prevalece sobre as seções 1, 5 e 8 abaixo.
Nada abaixo foi inferido de dispositivo físico ou de servidor Navidrome real.

## 1. Resumo

| Área                                                                                                                                            | Estado                                                                       |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Domínio, armazenamento, API OpenSubsonic, sessão, offline, sync                                                                                 | implementado e **TESTED** (fixtures, memória)                                |
| Interface (onboarding, início, busca, artista/álbum, playlists, favoritos, player, fila, letras, downloads, offline, compartilhamento, atalhos) | implementada e **TESTED** (RTL + Playwright em Chrome desktop)               |
| Motores de áudio nativos, secure store nativo, FS/transferência nativos                                                                         | **BLOCKED** (sem toolchains); ver `docs/engineering/native-blockers.md`      |
| APK / IPA / instaladores desktop                                                                                                                | scripts e configuração prontos; **NOT RUN** (sem JDK 21+SDK 36, Xcode, Rust) |
| Gates físicos (mobile, desktop real, 8 h, BT/chamada)                                                                                           | **NOT RUN**                                                                  |

O que existe hoje é um cliente completo em TypeScript rodando em um harness web com áudio **simulado**.
**Não é** um player nativo funcional: não reproduz áudio real, não mantém credenciais após recarregar e não baixa arquivos para o disco real.

## 2. Mapa de commits

| ID    | Commit    | Mensagem                                                              |
| ----- | --------- | --------------------------------------------------------------------- |
| S01   | `6cf10e5` | chore(workspace): bootstrap bun react typescript                      |
| S02   | `d420879` | chore(quality): configure lint format and test scripts                |
| S03   | `1a603ed` | chore(mobile): scaffold capacitor platforms                           |
| S04   | `f56dddd` | chore(desktop): scaffold tauri application                            |
| S05   | `a5933b4` | chore(test): create deterministic media and api fixtures              |
| S06   | `e875599` | feat(core): define domain models and typed errors                     |
| S07   | `3e9e711` | feat(storage): add versioned atomic local store                       |
| S08   | `fedc3ba` | feat(security): implement platform credential stores                  |
| S09   | `9d3d393` | feat(api): implement base url and transport adapters                  |
| S10   | `cd14ae9` | feat(api): implement auth and response envelopes                      |
| S11   | `a12b448` | feat(api): negotiate server capabilities and permissions              |
| S12   | `45b94a8` | feat(auth): implement session lifecycle                               |
| S13   | `790e8b5` | feat(api): implement artist album and track browsing                  |
| S14   | `8b13334` | feat(api): implement search genres and pagination                     |
| S15   | `67a1c3c` | feat(api): implement home and similar music lists                     |
| S16   | `99d2ed5` | feat(api): implement artwork and lyrics retrieval                     |
| FIX   | `3d8b69a` | fix(core): satisfy lint in semaphore test                             |
| S17   | `5a1e501` | feat(api): implement starred media operations                         |
| S18   | `53aebcd` | feat(api): implement playlist reads and creation                      |
| S19   | `4bd8db4` | feat(api): implement playlist mutations and conflicts                 |
| S20   | `832dbfa` | feat(api): implement share links and queue endpoints                  |
| S21   | `8599039` | feat(api): implement scrobble contract                                |
| S22   | `c1d4689` | feat(audio): define queue and playback state machine                  |
| S29   | `64d3c2e` | feat(audio): synchronize player state across lifecycle                |
| S30   | `723f475` | feat(audio): handle network transitions and source fallback           |
| S31   | `2bae067` | feat(offline): implement scoped media manifest                        |
| S32   | `b9dd09a` | feat(offline): implement download quality policies                    |
| S33   | `93318bd` | feat(offline): add resumable media transfer adapter                   |
| S34   | `10fca1f` | feat(offline): implement durable download scheduler                   |
| S35   | `12faeef` | feat(offline): validate and promote downloaded media atomically       |
| S36   | `5bce711` | feat(offline): manage album and playlist download sets                |
| S37   | `c607abc` | feat(offline): implement lru cache and retention rules                |
| S38   | `3d62f6a` | feat(offline): implement offline library and local search             |
| S39   | `2de8961` | feat(sync): persist favorite and playback operations                  |
| S40   | `a728fe9` | feat(sync): implement offline playlist drafts and conflicts           |
| S41   | `21241f9` | feat(sync): reconcile changes on reconnect                            |
| S42   | `1fa8c6b` | feat(ui): create shared design tokens and app identity                |
| S43   | `d097bb0` | feat(ui): implement app shell navigation and localization             |
| EXTRA | `8895910` | feat(platform): allow explicit per login plain http for local servers |
| S44   | `c6be70d` | feat(ui): implement server onboarding and account settings            |
| S45   | `7da3333` | feat(ui): implement home and discovery screens                        |
| S46   | `580e625` | feat(ui): implement search and genre navigation                       |
| S47   | `a966c8b` | feat(ui): implement artist and album screens with downloads           |
| S48   | `15f6a25` | feat(ui): implement playlist and favorites screens                    |
| S49   | `3ab3c30` | feat(ui): implement mini and full player                              |
| S50   | `b40834f` | feat(ui): implement queue controls and radio                          |
| S51   | `78031ca` | feat(ui): implement synchronized lyrics and artwork                   |
| S52   | `349923a` | feat(ui): implement downloads and storage settings                    |
| S53   | `89d8589` | feat(ui): implement offline mode and sync status                      |
| S54   | `b1930ab` | feat(ui): implement native sharing flows                              |
| S55   | `23d1955` | feat(ui): refine desktop layout and keyboard navigation               |
| S56   | `d51a071` | feat(test): add end-to-end flows and responsive checks                |
| S57   | `b96a0dd` | feat(test): add scale and resilience suites                           |
| S58   | `f03f457` | chore(security): audit permissions dependencies and logs              |
| B01   | `2543892` | chore(build): pin toolchains and platform prerequisites               |
| B02   | `431cf42` | chore(ci): configure local quality and future ci workflow             |
| B03   | `a97ee74` | chore(android): configure apk packaging and signing inputs            |
| B04   | `abd2553` | chore(ios): configure app bundle and sideload packaging               |
| B05   | `cf261ab` | chore(desktop): configure windows and linux installers                |
| B06   | `4cb7bcb` | chore(build): generate checksums and artifact manifests               |
| B07   | `aeb7a0f` | chore(release): document manual installation and updates              |
| S60   | `c963245` | chore(quality): document software test evidence                       |

Commits anteriores preservados: `a56498f`, `d5fa73f`, `bff26cd`. Mensagens `feat(test)` em S56/S57 divergem do plano (`chore(test)`); o histórico não foi reescrito.
S29–S43 vieram depois de S22 por dependência. `FIX` corrige lint do teste do semáforo; `EXTRA` adiciona HTTP simples com consentimento por login (pedido do fluxo de servidores locais).

## 3. Testes

Detalhes em `docs/engineering/test-matrix.md`. Resumo: 89 arquivos, **764 testes passando** (0 falhas, 0 ignorados); E2E Playwright **12/12**.
Cobertura v8: linhas 93,51 %, instruções 89,69 %, funções 88,66 %, ramos 81,81 %.
Escala/resiliência (em memória): busca em 50 000 faixas, manifesto de 5 000 artefatos, 1 000 downloads com concorrência ≤ 2, queda simulada no meio da escrita.
Verificação responsiva: sem rolagem horizontal em 320, 375, 768, 1280 e 1920 px nas rotas principais.

## 4. Segurança e licenças

- `bun audit`: nenhuma vulnerabilidade conhecida (449 pacotes). Uma advisory alta do Playwright (<1.55.1) foi eliminada atualizando para 1.56.1.
- `bun run audit:security`: aprovado (varredura de segredos em arquivos rastreados, pacotes de telemetria, primitivas de rede proibidas, CSP). Os arquivos de teste ficam fora da varredura porque contêm credenciais falsas propositais.
- `bun run audit:licenses`: 436 pacotes instalados, todos permissivos (MIT, Apache-2.0, ISC, BSD, BlueOak, 0BSD, Unlicense, CC0/CC-BY). Exceção documentada: `lightningcss` (MPL-2.0), ferramenta de build do Tailwind, sem modificação e não distribuída.
- CSP estrita (`apps/player/csp.ts`) injetada no build e igual ao `tauri.conf.json` (teste). `connect-src` precisa aceitar qualquer host https porque o servidor é do usuário.
- Sem telemetria; logs com redação; credenciais nunca em URL/log/armazenamento em texto.
- `THIRD_PARTY_NOTICES.md` lista dependências diretas. **Não há** lista de crates Rust nem auditoria de licenças/vulnerabilidades do `Cargo.lock` (`cargo deny`/`cargo audit` não rodados), nem SBOM transitivo formal.

## 5. Builds por plataforma

| Plataforma            | Resultado                                                                                       |
| --------------------- | ----------------------------------------------------------------------------------------------- |
| Web (`bun run build`) | **BUILT**                                                                                       |
| Android               | **NOT RUN** — `bun run preflight android` = BLOCKED (javac 1.8 detectado, exige 21; sem SDK 36) |
| iOS                   | **NOT RUN** — requer macOS/Xcode                                                                |
| Windows               | **NOT RUN** — sem Rust/MSVC                                                                     |
| Linux                 | **NOT RUN** — sem Rust                                                                          |

Retomada em 16/12 com Docker: os instaladores Linux foram gerados (commit `f6d0462`, `Cargo.lock` agora versionado; o pin de Rust subiu de 1.88 para 1.92 porque as crates do Tauri exigem 1.92). Android, iOS e Windows seguem sem artefato. Fluxo de assinatura Android e AltStore documentado em `docs/installation/`.

## 6. Decisões arquiteturais

19 ADRs em `docs/adr/` (plugins próprios, Capacitor 8/TS 6, ports/adapters, HashRouter, mutações incertas, modelo offline, download, scrobble, letras, rascunhos, HTTP com consentimento, URLs efêmeras, adaptadores do harness, favoritos otimistas, compartilhamento, CSP, E2E sintético, exceção MPL de build).

## 7. Desvios de processo (TDD e commits)

- Red→Green foi observado na maioria dos itens, mas **não separadamente** em alguns adaptadores e composições escritos junto com os testes (S29, S36, S38, S39, `SessionGate`, mensagens de erro, semáforo, edição de playlists). S02–S04 são ferramentas/scaffold.
- S56 e S57 usam prefixo `feat(test)` em vez de `chore(test)` do plano; S59 não foi criado (nenhum refactor necessário).
- Instalação de Node por script foi bloqueada e não repetida; nenhum toolchain foi instalado globalmente.

## 8. Limitações e pendências

1. Motores nativos (S23–S28), secure store nativo e FS/transferência nativos: **não escritos** (ver `native-blockers.md`).
2. Scrobble offline: `SyncService.recordScrobble` existe, mas nada o chama a partir da reprodução.
3. Playlist offline só abre com dados carregados na sessão atual; capas offline não são servidas.
4. HTTP simples em celulares exige configuração de rede nativa não incluída.
5. `CapacitorHttp`/plugin HTTP do Tauri não habilitados: CORS vale nas webviews nativas.
6. Ícones adaptativos do Android continuam padrão do Capacitor.
7. Sem teste contra Navidrome real; sem medição de contraste com ferramenta; leitores de tela só via consultas RTL.
8. Workflow manual de build (`.github/workflows/build.yml`) nunca foi executado.

## 9. Estado do repositório e push

Verificação final registrada na resposta da conversa (`git status --short`, `git log --oneline`).
Ponto de atenção: `origin/main` aponta para `c1d4689` (S22). O reflog marca duas atualizações "by push" em 16/12/2026 às 00:27 e 00:30.
**Nenhum comando `git push` consta no histórico desta execução**; os pushes foram feitos por outro meio (provavelmente manualmente pelo proprietário). Os commits posteriores a S22 não foram enviados.
Nenhuma tag, PR ou release foi criada.
