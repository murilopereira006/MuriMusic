# Roadmap

Oito recursos planejados, **ainda não implementados**. A ordem não é compromisso. Cada item exige plano, testes (TDD) e
critérios de aceite próprios antes de começar.

## Recursos planejados

| Item                                            | Observações                                                                                                                                                                                                                                                                                 |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ícone no atalho do build                        | Ícone do app nos instaladores e no atalho (AppImage/DEB no Linux; depois Windows). Hoje usa o ícone padrão.                                                                                                                                                                                 |
| Botão para adicionar música à fila              | Ação "adicionar à fila" nas listas, álbuns e busca. O motor já tem `addToEnd` e `playNext`; falta a interface.                                                                                                                                                                              |
| Equalizador de 10 bandas                        | Presets, preamp com proteção contra clipping e bypass. Desktop: DSP em Rust antes da saída. Android: `AudioProcessor` do Media3. iOS: prova de conceito com AVAudioEngine/AVAudioUnitEQ. Teste de resposta em frequência.                                                                   |
| Compartilhamento                                | Ampliar os fluxos de compartilhamento existentes (links públicos do Navidrome) para o app desktop e para mais telas.                                                                                                                                                                        |
| Sugestões                                       | Recurso de sugestões de músicas. Escopo a definir: usar apenas o que o Navidrome oferece (similares, rádio, aleatórias), sem recomendador próprio nem telemetria.                                                                                                                           |
| Linha do tempo de álbuns (discografia)          | Na página do artista, álbuns em ordem cronológica por ano de lançamento, com filtros por tipo (álbum, single, ao vivo).                                                                                                                                                                     |
| Retrospectiva por usuário                       | Resumo do que o usuário mais ouviu no período. Exige histórico de reprodução local ou do servidor, sem backend próprio e sem telemetria.                                                                                                                                                    |
| Mapa vetorial de indicação (k-hop neighborhood) | Mapa vetorial de indicação de músicas/artistas baseado na vizinhança de k saltos (k-hop neighborhood) em um grafo de relações (artistas similares, gêneros, álbuns, playlists). Escopo a definir: calculado localmente a partir dos dados do Navidrome, sem backend próprio nem telemetria. |

## Já previsto no plano para depois

ReplayGain, gapless e crossfade, equalizador paramétrico/AutoEq, Android Auto e CarPlay, AirPlay dedicado.
Pendências técnicas atuais: ver `docs/engineering/containerized-native-report.md`.
