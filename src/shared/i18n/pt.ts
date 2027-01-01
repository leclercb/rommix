import type { Catalog } from './catalog.ts'

/**
 * RomMix em português.
 *
 * Declarado como `Catalog`: uma entrada adicionada a `en.ts` e esquecida aqui
 * falha na checagem de tipos, em vez de sair calada em inglês.
 *
 * É o português do Brasil. O RomMix só olha a parte principal do idioma, então
 * um sistema em `pt-PT` também lê este arquivo.
 *
 * Nomes próprios não são traduzidos — RomM, RomMix, Flatpak, Flathub,
 * AppImage, BIOS — nem os rótulos que a pessoa vai procurar dentro de outro
 * programa: “Tools → Install Firmware” está escrito em um menu que continua em
 * inglês. “Save”, “save state” e “core” ficam como quem joga em emulador diz.
 */
export const pt: Catalog = {
  // -- palavras compartilhadas ----------------------------------------------

  'action.back': 'Voltar',
  'action.cancel': 'Cancelar',
  'action.pause': 'Pausar',
  'action.resume': 'Retomar',
  'action.close': 'Fechar',
  'action.keep': 'Manter',
  'action.delete': 'Excluir',
  'action.next': 'Avançar',
  'action.select': 'Selecionar',
  'action.open': 'Abrir',
  'action.search': 'Buscar',
  'action.navigate': 'Navegar',
  'action.menu': 'Menu',
  'action.type': 'Digitar',
  'action.install': 'Instalar',
  'action.installAll': 'Instalar tudo',
  'action.reinstall': 'Reinstalar',
  'action.uninstall': 'Desinstalar',
  'action.download': 'Baixar',
  'action.tryAgain': 'Tentar de novo',
  'action.trying': 'Tentando…',
  'action.checking': 'Verificando…',
  'action.installing': 'Instalando…',
  'action.starting': 'Iniciando…',
  'action.expand': 'Expandir',
  'action.collapse': 'Recolher',
  'action.moveUp': 'Mover para cima',
  'action.moveDown': 'Mover para baixo',
  'action.previousTab': 'Aba anterior',
  'action.nextTab': 'Próxima aba',
  'action.rowActions': 'Ações da linha',
  'action.openInBrowser': 'Abrir no navegador',

  'value.on': 'Ligado',
  'value.off': 'Desligado',
  'value.yes': 'sim',
  'value.no': 'não',
  'value.yesTitle': 'Sim',
  'value.noTitle': 'Não',
  'value.auto': 'Automático',
  'value.none': 'Nenhum',
  'value.unknown': 'desconhecido',
  'value.never': 'nunca',
  'value.notConfigured': 'Não configurado',
  'value.progressBytes': '{received} de {total}',
  'value.progressFiles': 'Arquivo {done} de {total}',

  'key.enter': 'Enter',
  'key.esc': 'Esc',

  // -- a estrutura do aplicativo --------------------------------------------

  'nav.home': 'Início',
  'nav.library': 'Biblioteca',
  'nav.collections': 'Coleções',
  'nav.downloads': 'Downloads',
  'nav.emulators': 'Emuladores',
  'nav.bios': 'BIOS',
  'nav.settings': 'Configurações',

  'app.notConnected': 'Não conectado',
  'app.offline': 'Offline',
  'app.offlineNotice': 'O RomMix está no modo offline — não foi possível acessar o servidor RomM.',
  'app.loading': 'Carregando',
  'app.qrCode': 'Código QR',
  'app.credit': 'Desenvolvido com {heart} por leclercb',
  'app.version': 'v{version}',
  'app.buildVersion': 'v{version} · {commit}',
  'app.quitTitle': 'Sair do RomMix?',
  'app.stay': 'Ficar',
  'app.sleep': 'Suspender',
  'app.restartMachine': 'Reiniciar',
  'app.turnOff': 'Desligar',
  'app.quit': 'Sair',
  'app.quitRomMix': 'Sair do RomMix',
  'app.gettingReady': 'Preparando',
  'app.gameRunning': 'Jogo em execução',
  'app.emulatorHasFocus': 'O emulador está em primeiro plano. Feche-o para voltar.',
  'app.emulatorRunning': '{name} está em execução',
  'app.holdToClose': 'Segure {key} para fechá-lo daqui.',
  'app.closeEmulator': 'Fechar o emulador',
  'app.notClosing': 'Ele não fechou. Forçar o fechamento perde tudo o que não foi salvo.',
  'app.holdToForce': 'Segure {key} de novo para forçar.',
  'app.forceClose': 'Forçar fechamento',
  'app.askingEmulatorToQuit': 'Pedindo ao emulador para fechar…',
  'app.closingEmulatorNow': 'Fechando agora…',
  'app.couldNotClose': 'Ele continua em execução. O RomMix não tem outra forma de fechá-lo.',

  // -- avisos da estrutura --------------------------------------------------

  'toast.updateAvailable': 'RomMix {version} disponível',
  'toast.updateAvailableSettings': 'RomMix {version} disponível — veja em Configurações',
  'toast.updateReadyRestart': 'RomMix {version} está pronto — reinicie para usar',
  'toast.updateReadyQuit': 'RomMix {version} está pronto — saia e abra de novo',
  'toast.downloadComplete': 'Download concluído',
  'toast.downloadPaused': 'Download pausado',
  'toast.downloadWaitingForServer': 'Aguardando o RomM voltar',
  'toast.downloadResumed': 'Download retomado',
  'toast.downloadRequeued': 'De volta à fila',
  'toast.downloadCancelled': 'Download cancelado',
  'toast.adoptedOne': 'Já estava no disco — adicionado à sua biblioteca',
  'toast.adoptedMany_one': '{count} jogo já estava no disco — adicionado à sua biblioteca',
  'toast.adoptedMany_other': '{count} jogos já estavam no disco — adicionados à sua biblioteca',

  // -- a demonstração publicada ---------------------------------------------

  'demo.notAvailable': 'Não disponível na prévia web',
  'demo.noEmulator': 'Não há emulador na prévia web',
  'demo.noFirmware': 'Firmware inexistente',
  'demo.nothingToReplace': 'Esta é a prévia web, então não há nada aqui para substituir.',
  'demo.nothingChecked': 'Esta é a prévia web: nada foi verificado de fato.',
  'demo.connectionClosed': 'O servidor fechou a conexão antes de o arquivo ficar completo.',
  'demo.variantFaster': 'mais rápido, menos preciso',
  'demo.variantDefault': 'Escolha do RomMix',
  'demo.title': 'RomMix — demonstração',
  'demo.description':
    'A interface do RomMix, rodando com a biblioteca homebrew da demonstração pública do RomM. Nenhum servidor ou emulador é usado, e nada é baixado.',

  // -- primeira configuração ------------------------------------------------

  'setup.stepOf': 'Etapa {step} de {total}',
  'setup.interfaceTitle': 'Como o RomMix deve ser exibido?',
  'setup.interfaceSubtitle':
    'O idioma, as cores e o tamanho. Os três podem ser alterados depois em Configurações.',
  'setup.scaleHint': 'A interface inteira, não só o texto.',
  'setup.storageTitle': 'Para onde vão os jogos baixados?',
  'setup.storageSubtitle':
    'Onde cada ROM será gravada. É mais fácil decidir agora do que com jogos já no disco.',

  // -- configurações que o assistente compartilha ---------------------------

  'control.scale': 'Escala',
  'storage.label': 'Para onde vão os jogos baixados',
  'storage.hintShared':
    'Uma pasta para tudo. É preciso apontar cada emulador para ela uma vez. Trocar de emulador não move nada, e dá para baixar um jogo antes de instalar algo que o rode.',
  'storage.hintPerEmulator':
    'A pasta de ROMs de cada emulador, para os jogos aparecerem na lista dele quando você o abrir. Trocar o emulador de uma plataforma exige baixar os jogos dela de novo.',
  'storage.toEmulatorTitle': 'Guardar os jogos na pasta de cada emulador?',
  'storage.toEmulatorBody':
    'Os downloads irão para a pasta de ROMs do emulador que roda a plataforma. É isso que os coloca na lista de jogos dele quando você o abre, e é isso que os prende a ele:',
  'storage.toEmulatorChange':
    'Trocar o emulador de uma plataforma deixa os jogos dela na pasta do antigo. O RomMix deixa de contá-los como baixados e os oferece de novo.',
  'storage.toEmulatorMissing':
    'Não dá para baixar um jogo de uma plataforma que ainda não tem emulador instalado.',
  'storage.toEmulatorExisting':
    'Os jogos que já estão na pasta do RomMix ficam lá e são oferecidos de novo; volte a opção e eles reaparecem.',
  'storage.toEmulatorKeep': 'Manter uma pasta só',
  'storage.toEmulatorConfirm': 'Usar a pasta de cada emulador',
  'storage.toSharedTitle': 'Guardar todos os jogos em uma pasta só?',
  'storage.toSharedBody':
    'Os downloads irão para a pasta de ROMs do próprio RomMix, que nenhum emulador lê até ser configurado para isso:',
  'storage.toSharedSetup':
    'Adicione essa pasta aos diretórios de jogos de cada emulador, ou eles não listarão o que o RomMix baixou. A verificação prévia mostra qual é a pasta.',
  'storage.toSharedFree':
    'Depois disso, trocar o emulador de uma plataforma não move nem baixa nada de novo, e dá para baixar um jogo antes de instalar algo que o rode.',
  'storage.toSharedExisting':
    'Os jogos que já estão na pasta de um emulador ficam lá e são oferecidos de novo; volte a opção e eles reaparecem.',
  'storage.toSharedKeep': 'Manter a pasta de cada emulador',
  'storage.toSharedConfirm': 'Usar uma pasta só',
  'storage.optionEmulator': 'Pasta de cada emulador',
  'storage.optionRomMix': 'Pasta do RomMix',

  // -- conexão --------------------------------------------------------------

  'connect.title': 'Conectar ao RomM',
  'connect.subtitle': 'Indique ao RomMix o seu servidor RomM.',
  'connect.serverAddress': 'Endereço do servidor',
  'connect.serverAddressHint': 'O mesmo endereço que você usa para a interface web do RomM.',
  'connect.acceptSelfSigned': 'Aceitar certificados autoassinados',
  'connect.acceptSelfSignedHint':
    'Ative se o seu servidor RomM usa um certificado criado por você.',
  'connect.howSignIn': 'Como você quer entrar?',
  'connect.modeDevice': 'Parear este dispositivo',
  'connect.modeToken': 'Token de API',
  'connect.modePassword': 'Usuário e senha',
  'connect.deviceExplainer':
    'O RomMix mostra um código curto que você aprova no RomM em qualquer navegador. Sem digitar senha na TV.',
  'connect.tokenHint': 'Crie um no RomM em Administration → Client tokens.',
  'connect.username': 'Usuário',
  'connect.password': 'Senha',
  'connect.contacting': 'Contatando o servidor…',
  'connect.startPairing': 'Iniciar pareamento',
  'connect.connecting': 'Conectando…',
  'connect.connect': 'Conectar',
  'connect.connectedAs': 'Conectado ao RomM como {user}',
  'connect.someone': 'usuário',
  'connect.pairTitle': 'Aprovar este dispositivo',
  'connect.pairExplainer':
    'Escaneie com o celular, ou abra o endereço abaixo em qualquer dispositivo, e digite o código para dar ao RomMix acesso à sua biblioteca.',
  'connect.pairOpen': 'Abrir no navegador',
  'connect.pairExpiresIn': 'O código expira em',
  'connect.pairTimeLeft': '{minutes}min {seconds}s',
  'connect.pairExpired': 'O código de pareamento expirou. Tente de novo.',

  // -- início ---------------------------------------------------------------

  'home.continuePlaying': 'Continuar jogando',
  'home.readyToPlay': 'Prontos para jogar',
  'home.favourites': 'Favoritos',
  'home.recentlyAdded': 'Adicionados recentemente',
  'home.empty':
    'Sua biblioteca do RomM parece vazia. Adicione ROMs no servidor e execute uma varredura.',
  'home.emptyOffline': 'Ainda não há nada baixado neste dispositivo.',
  'home.pressToOpen': 'Pressione {key} para abrir',

  // -- biblioteca -----------------------------------------------------------

  'library.title': 'Biblioteca',
  'library.browseAll': 'Tudo o que há no seu servidor RomM.',
  'library.count_one': '{count} jogo',
  'library.count_other': '{count} jogos',
  'library.countOnPlatform_one': '{count} jogo de {platform}',
  'library.countOnPlatform_other': '{count} jogos de {platform}',
  'library.searchPlaceholder': 'Título do jogo…',
  'library.searchHint': 'Pressione {key} para vir até aqui, Escape para sair do campo.',
  'library.allPlatforms': 'Todas as plataformas',
  'library.scopeLabel': 'Mostrar:',
  'library.searchLabel': 'Buscar:',
  'library.platformLabel': 'Plataforma:',
  'library.scopeAll': 'Todos os jogos',
  'library.scopeDownloaded': 'Somente baixados',
  'library.noneDownloaded': 'Nenhum jogo baixado ainda.',
  'library.platformChip': '{name} ({count})',
  'library.noMatches': 'Nenhum jogo corresponde a essa busca.',
  'library.thatIsAll_one': 'Esse é o único.',
  'library.thatIsAll_other': 'Esses são todos os {count}.',
  'library.downloadedMark': 'Baixado',
  'library.versions_one': '{count} versão',
  'library.versions_other': '{count} versões',
  'versions.current': 'Versão atual',
  'versions.marked': 'Padrão',
  'versions.markedHint': 'Marcada no RomM como a versão que representa este jogo.',
  'versions.picked': 'Padrão (RomM)',
  'versions.pickedHint': 'Nenhuma está marcada no RomM, então o RomM escolheu esta.',

  // -- as prateleiras do usuário no RomM ------------------------------------

  'collections.mine': 'Coleções',
  'collections.derived': 'Coleções virtuais',
  'collections.count_one': '{count} coleção',
  'collections.count_other': '{count} coleções',
  'collections.openExpand': 'Abrir · Expandir',
  'collections.subtitle': 'As coleções que você criou no RomM e as que o próprio RomM monta.',
  'collections.empty': 'Ainda não há coleções no seu servidor RomM.',
  'collections.emptyShelf': 'Nada nesta coleção.',
  'status.button': 'Progresso',
  'status.dialogTitle': 'Até onde você chegou?',
  'status.none': 'Não informado',
  'status.incomplete': 'Jogando',
  'status.finished': 'Zerado',
  'status.completed_100': '100% completo',
  'status.retired': 'Abandonado',
  'status.never_playing': 'Não é para mim',
  'status.set': 'Marcado como {status}',
  'status.cleared': 'Progresso removido',
  'collections.button': 'Coleções',
  'collections.dialogTitle': 'Quais coleções?',
  'collections.none': 'Você ainda não tem coleções no RomM. Crie uma lá e ela aparecerá aqui.',
  'collections.on': 'Incluído',
  'collections.off': 'Adicionar',
  'collections.add': 'Adicionar a esta coleção',
  'collections.remove': 'Remover desta coleção',

  // -- downloads ------------------------------------------------------------

  'downloads.onDisk_one': '{count} jogo no disco · {size}',
  'downloads.onDisk_other': '{count} jogos no disco · {size}',
  'downloads.now': 'Baixar agora',
  'downloads.next': 'Baixar em seguida',
  'downloads.notResumable': 'não pode ser retomado',
  'downloads.state.paused': 'Pausado',
  'downloads.state.stalled': 'Aguardando o RomM',
  'downloads.state.queued': 'Na fila',
  'downloads.state.downloading': 'Baixando',
  'downloads.state.checking': 'Verificando',
  'downloads.state.extracting': 'Extraindo',
  'downloads.state.installing': 'Instalando',
  'downloads.state.done': 'Instalado',
  'downloads.state.error': 'Falhou',
  'downloads.state.cancelled': 'Cancelado',
  'downloads.sort.recent': 'Adicionados recentemente',
  'downloads.sort.largest': 'Maiores primeiro',
  'downloads.sort.name': 'Nome',
  'downloads.tabActivity': 'Atividade',
  'downloads.tabDevice': 'Neste dispositivo',
  'downloads.checkingTitle': 'Verificando sua biblioteca',
  'downloads.checkedOf': '{checked} de {total} jogos verificados',
  'downloads.askingRomM': 'Perguntando ao RomM o que você tem…',
  'downloads.checkExplainer':
    'Cada jogo do servidor é comparado com a pasta em que seria instalado.',
  'downloads.nothingTransferring': 'Nenhuma transferência. Escolha um jogo e pressione Baixar.',
  'downloads.recent': 'Recentes',
  'downloads.clearFinished': 'Limpar concluídos',
  'downloads.cleared_one': '{count} transferência concluída removida da lista',
  'downloads.cleared_other': '{count} transferências concluídas removidas da lista',
  'downloads.driveFree': '{free} livres',
  'downloads.driveOf': 'de {total}',
  'downloads.sortBy': 'Ordenar: {mode}',
  'downloads.groupBySystem': 'Agrupar por sistema: {value}',
  'downloads.syncWithDisk': 'Sincronizar com o disco',
  'downloads.nothingDownloaded': 'Nada baixado ainda. Escolha um jogo e pressione Baixar.',
  'downloads.showMore': 'Mostrar mais {count} de {total}',
  'downloads.openExpand': 'Abrir · Expandir',
  'downloads.groupMeta_one': '{count} jogo · {size}',
  'downloads.groupMeta_other': '{count} jogos · {size}',
  'downloads.fileCount_one': '{count} arquivo',
  'downloads.fileCount_other': '{count} arquivos',
  'downloads.syncFound_one': '{count} encontrado no disco',
  'downloads.syncFound_other': '{count} encontrados no disco',
  'downloads.syncRemoved_one': '{count} não está mais lá',
  'downloads.syncRemoved_other': '{count} não estão mais lá',
  'downloads.syncUnchanged_one': '{count} jogo verificado — nada mudou',
  'downloads.syncUnchanged_other': '{count} jogos verificados — nada mudou',
  'downloads.uninstalled': 'Desinstalado',

  'uninstall.title': 'Desinstalar este jogo?',
  'uninstall.body': 'O jogo será excluído de {folder}. Seus saves no RomM serão mantidos.',
  'uninstall.freeing': 'Desinstalar, liberando {size}',

  // -- BIOS -----------------------------------------------------------------

  'bios.allInPlace': 'Todos os arquivos de BIOS que o RomMix conhece estão no lugar.',
  'bios.missingSummary_one': '{count} arquivo faltando, {fetchable} no seu servidor RomM',
  'bios.missingSummary_other': '{count} arquivos faltando, {fetchable} deles no seu servidor RomM',
  'bios.explainer':
    'Os arquivos de BIOS vêm do seu servidor RomM. Envie-os para lá dentro de uma plataforma e o RomMix os copia para o emulador que a roda. Nada vem de outro lugar.',
  'bios.nothingToInstall': 'Nada para instalar',
  'bios.recheck': 'Verificar de novo',
  'bios.noPlatforms': 'Ainda não há plataformas no seu servidor RomM.',
  'bios.installingTitle': 'Instalando arquivos de BIOS',
  'bios.workingOut': 'Descobrindo o que falta…',
  'bios.checkedAllInPlace': 'Verificado — todos os arquivos de BIOS estão no lugar',
  'bios.checkedMissing_one': 'Verificado — ainda falta {count} arquivo',
  'bios.checkedMissing_other': 'Verificado — ainda faltam {count} arquivos',
  'bios.fileInstalled': '{file} instalado',
  'bios.syncInstalled_one': '{count} instalado',
  'bios.syncInstalled_other': '{count} instalados',
  'bios.syncFailed_one': '{count} falhou',
  'bios.syncFailed_other': '{count} falharam',
  'bios.syncUnavailable_one': '{count} não está no servidor',
  'bios.syncUnavailable_other': '{count} não estão no servidor',
  'bios.groupMeta_one': '{installed} de {count} arquivo no lugar',
  'bios.groupMeta_other': '{installed} de {count} arquivos no lugar',
  'bios.statusUnknown': 'Desconhecido',
  'bios.statusMissing_one': '{count} faltando',
  'bios.statusMissing_other': '{count} faltando',
  'bios.statusReady': 'Pronto',
  'bios.itemInstalled': 'Instalado',
  'bios.itemRequired': 'Obrigatório',
  'bios.itemOptional': 'Opcional',
  'bios.itemVerified': 'Verificado',
  'bios.uploadedForPlatform': 'Enviado ao RomM para esta plataforma',
  'bios.notOnServer': 'Não está no seu servidor',

  // O que é cada arquivo de BIOS, na linha abaixo do nome.

  'bios.note.scph5500': 'BIOS do PlayStation — Japão',
  'bios.note.scph5501': 'BIOS do PlayStation — América do Norte',
  'bios.note.scph5502': 'BIOS do PlayStation — Europa',
  'bios.note.saturnBios': 'BIOS do Saturn, com o nome que a maioria dos cores lê',
  'bios.note.sega101': 'BIOS do Saturn — Japão',
  'bios.note.mpr17933': 'BIOS do Saturn — América do Norte e Europa',
  'bios.note.segaCdU': 'BIOS do Sega CD — América do Norte',
  'bios.note.segaCdE': 'BIOS do Mega-CD — Europa',
  'bios.note.segaCdJ': 'BIOS do Mega-CD — Japão',
  'bios.note.dcBoot': 'ROM de boot do Dreamcast',
  'bios.note.syscard3': 'PC Engine CD System Card 3',
  'bios.note.neogeo': 'Conjunto de BIOS do Neo Geo',
  'bios.note.neocd': 'BIOS do Neo Geo CD — modelo CDZ',
  'bios.note.disksys': 'BIOS do Famicom Disk System',
  'bios.note.gbaBios': 'BIOS do Game Boy Advance — melhora a precisão',
  'bios.note.ndsBios7': 'BIOS ARM7 do Nintendo DS',
  'bios.note.ndsBios9': 'BIOS ARM9 do Nintendo DS',
  'bios.note.ndsFirmware': 'Firmware do Nintendo DS',
  'bios.note.prodKeys': 'Chaves mestras do console — nada é descriptografado sem elas',
  'bios.note.titleKeys': 'Chaves por título, para jogos instalados, atualizações e DLC',
  'bios.note.panafz10': 'BIOS do 3DO — Panasonic FZ-10',
  'bios.note.cdimono1': 'ROMs de boot do CD-i, em um único arquivo compactado',
  'bios.note.lynxboot': 'ROM de boot do Atari Lynx',
  'bios.note.atari5200': 'BIOS do Atari 5200',
  'bios.note.atari7800': 'BIOS do Atari 7800 — América do Norte',
  'bios.note.tos': 'Imagem TOS do Atari ST',
  'bios.note.jaguarCd': 'ROM de boot do Jaguar CD — substitui a do próprio core',
  'bios.note.colecovision': 'BIOS do ColecoVision',
  'bios.note.intvExec': 'ROM executiva do Intellivision',
  'bios.note.intvGrom': 'ROM gráfica do Intellivision',
  'bios.note.channelfPsu1': 'BIOS do Channel F, primeira metade',
  'bios.note.channelfPsu2': 'BIOS do Channel F, segunda metade',
  'bios.note.channelf2Psu1': 'BIOS do Channel F II, primeira metade',
  'bios.note.o2rom': 'BIOS do Odyssey 2',
  'bios.note.pcfx': 'BIOS do PC-FX',
  'bios.note.n88': 'BIOS do PC-8801',
  'bios.note.n88Ext': 'BIOS de extensão do PC-8801',
  'bios.note.n88Disk': 'BIOS de disco do PC-8801 — nenhuma imagem de disco carrega sem ela',
  'bios.note.n88Kanji': 'Fonte kanji do PC-8801',
  'bios.note.np2Bios': 'BIOS do PC-9801 — sem ela, o core usa a sua própria',
  'bios.note.np2Font': 'Fonte do PC-9801, para a exibição de texto',
  'bios.note.np2Sound': 'ROM da placa de som do PC-9801',
  'bios.note.x1Ipl': 'ROM IPL do Sharp X1',
  'bios.note.x68000Ipl': 'ROM IPL do X68000',
  'bios.note.x68000Cgrom': 'ROM do gerador de caracteres do X68000',
  'bios.note.kickstart13': 'Kickstart 1.3 — Amiga 500',
  'bios.note.kickstart31A1200': 'Kickstart 3.1 — Amiga 1200',
  'bios.note.kickstart31Cd32': 'Kickstart 3.1 — CD32',
  'bios.note.kickstart31Cd32Ext': 'ROM estendida do CD32',
  'bios.note.macIIRom': 'ROM do Macintosh II',
  'bios.note.vircon32Bios': 'BIOS do Vircon32 — substitui a que vem com o core',

  // Sistemas cuja BIOS é mais do que um arquivo para copiar.

  'bios.setup.ps2':
    'O PlayStation 2 precisa de uma BIOS extraída de um console real. O nome do arquivo varia conforme o modelo, então o que for enviado ao RomM para esta plataforma é instalado como está.',
  'bios.setup.ps3': 'O PlayStation 3 precisa do firmware instalado pelo próprio RPCS3.',
  'bios.setup.psvita': 'O PlayStation Vita precisa de um firmware instalado pelo Vita3K.',
  'bios.setup.n3ds':
    'O 3DS precisa das fontes compartilhadas e das chaves AES extraídas de um console.',
  'bios.setup.switch': 'O Switch precisa do prod.keys e do firmware extraídos de um console.',
  'bios.setup.wiiu': 'O Wii U precisa das chaves e do OTP extraídos de um console.',
  'bios.setup.saturn': 'Os cores de Saturn não concordam sobre o nome do arquivo de BIOS.',
  'bios.setup.colecovision':
    'O ColecoVision roda em um core que lê uma pasta inteira da máquina, não um único arquivo.',
  'bios.setup.x1': 'O core do X1 lê a ROM IPL de uma pasta xmil dentro da pasta de BIOS.',
  'bios.setup.x68000': 'O core do X68000 lê as ROMs de uma pasta keropi dentro da pasta de BIOS.',
  'bios.setup.n64dd': 'O 64DD precisa da ROM IPL, que cada core espera com um nome diferente.',
  'bios.setup.pc98': 'O core do PC-98 lê a BIOS de uma pasta np2kai dentro da pasta de BIOS.',
  'bios.setup.cdimono1':
    'O core do CD-i lê as ROMs de boot de uma pasta same_cdi/bios dentro da pasta de BIOS.',

  // Por que a BIOS de uma plataforma não pode ser colocada no lugar.

  'bios.blockedNoMapping':
    'O RomMix não tem uma pasta associada a {platform}, então não sabe qual emulador a roda. Adicione uma a systemOverrides no settings.json.',
  'bios.blockedNoEmulator': 'Nenhum emulador instalado roda {system}.',
  'bios.blockedNoFolder': 'O RomMix não sabe onde o {name} guarda os arquivos de BIOS.',

  // -- um jogo --------------------------------------------------------------

  'game.fallbackTitle': 'Jogo',
  'game.play': 'Jogar',
  'game.playOnRomm': 'Jogar no RomM',
  'game.rommBrowser': 'No navegador',
  'game.rommStream': 'Transmitido do servidor',
  'player.howToLeave': 'Segure Start ou Esc para voltar ao RomMix',
  'game.running': 'Em execução…',
  'game.newFiles_one': '{count} arquivo novo · {size}',
  'game.newFiles_other': '{count} arquivos novos · {size}',
  'game.resumeDownload': 'Retomar download ({percent}%)',
  'game.pauseDownload': 'Pausar download ({percent}%)',
  'game.cancelDownload': 'Cancelar download ({percent}%)',
  'game.addFavourite': 'Adicionar aos favoritos',
  'game.removeFavourite': 'Remover dos favoritos',
  'game.runWith': 'Rodar com',
  'game.pullSaves': 'Baixar saves',
  'game.pushSaves': 'Enviar saves',
  'game.openBios': 'Abrir BIOS',
  'game.noEmulatorTitle': 'Nenhum emulador para {platform}',
  'game.noEmulatorBody':
    'Nada instalado aqui roda jogos de {platform}. Instale um emulador agora, ou baixe o jogo e instale um depois.',
  'game.noEmulatorNone':
    'O RomMix não tem emulador para {platform}, então não consegue iniciar este jogo. O download funciona mesmo assim.',
  'game.installEmulator': 'Instalar um emulador',
  'game.downloadAnyway': 'Baixar mesmo assim',
  'setup.dontShowAgain': 'Não mostrar de novo',
  'game.readMore': 'Ler mais',
  'game.showLess': 'Mostrar menos',
  'game.tabDetails': 'Detalhes',
  'game.tabSaves': 'Saves',
  'game.tabFiles': 'Arquivos',
  'game.tabScreenshots': 'Capturas de tela',
  'game.tabManual': 'Manual',
  'game.tabAchievements': 'Conquistas',
  'game.tabVersions': 'Versões',
  'game.revision': 'Rev {revision}',
  'game.ratingOutOf': '/ 100',
  'game.runningAsk':
    'O jogo está em execução. Ao fechar o emulador, o RomMix vai perguntar o que enviar ao RomM.',
  'game.runningAuto':
    'O jogo está em execução. Ao fechar o emulador, o RomMix vai sincronizar seus saves com o RomM.',
  'game.biosMissing_one':
    '{platform} precisa de {files} para iniciar a maioria dos jogos, e o arquivo não está instalado.',
  'game.biosMissing_other':
    '{platform} precisa de {files} para iniciar a maioria dos jogos, e os arquivos não estão instalados.',
  'game.biosSetup': '{platform} precisa da BIOS configurada para os jogos rodarem.',
  'setup.hidden': 'Etapas de configuração ocultadas para {emulator}',
  'game.alreadyDownloaded': 'Já foi baixado',
  'game.downloadStarted': 'Download iniciado',
  'game.downloadQueued': 'Adicionado à fila',
  'game.couldNotStart': 'Não foi possível iniciar o jogo',
  'game.sessionEnded': 'Sessão encerrada',
  'game.sessionPending_one': 'Sessão encerrada — {count} arquivo para enviar',
  'game.sessionPending_other': 'Sessão encerrada — {count} arquivos para enviar',
  'game.sessionSent_one': 'Sessão encerrada — {count} save enviado ao RomM',
  'game.sessionSent_other': 'Sessão encerrada — {count} saves enviados ao RomM',
  'game.favouriteAdded': 'Adicionado aos favoritos no RomM',
  'game.favouriteRemoved': 'Removido dos favoritos',

  // As quatro perguntas antes de algo que não tem volta.

  'game.variantTitle': 'Como os jogos de {system} devem rodar?',
  'game.variantBody':
    'O {emulator} oferece várias opções. A escolha fica salva para {system} — mude depois em Rodar com',
  'game.deleteSaveTitle': 'Excluir este save?',
  'game.deleteStateTitle': 'Excluir este save state?',
  'game.deleteAssetBody': '{file} — {location}',
  'game.deleteOnlyCopy': 'Esta é a única cópia.',
  'game.deleteAt': 'Excluir {where}',
  'game.pushTitle_one': 'Enviar {count} arquivo ao RomM?',
  'game.pushTitle_other': 'Enviar {count} arquivos ao RomM?',
  'game.pushUploadedAs': 'Enviado como {device}.',
  'game.pushSend': 'Enviar ao RomM',
  'game.pushSendNoAsk': 'Enviar e não perguntar de novo',

  // -- o que um envio está prestes a mandar ---------------------------------

  'push.folderAsZip': 'pasta, enviada como um único zip',
  'push.replaces': '{local} → RomM {remote}',
  'push.replacesFrom': '{local} → RomM {remote} · de {device}',
  'push.sendsNew': '{local} → novo no RomM',
  'push.thisDevice': 'este dispositivo',
  'push.anotherDevice': 'outro dispositivo',
  'push.andMore_one': 'e mais {count} arquivo.',
  'push.andMore_other': 'e mais {count} arquivos.',

  // -- saves ----------------------------------------------------------------

  'asset.save': 'Save',
  'asset.state': 'Save state',

  'saves.synced': 'Sincronizado',
  'saves.syncedHint': 'Este dispositivo e o RomM têm o mesmo arquivo.',
  'saves.localNewer': 'Mais recente aqui',
  'saves.localNewerHint': 'Jogado desde o último envio. Use Enviar saves para enviá-lo.',
  'saves.localOnly': 'Não está no RomM',
  'saves.localOnlyHint': 'Só neste dispositivo. Use Enviar saves para enviá-lo.',
  'saves.unchecked': 'Neste dispositivo',
  'saves.uncheckedHint':
    'Neste dispositivo. Não foi possível consultar o RomM, então não dá para saber se ele tem este arquivo.',
  'saves.waitingConflict':
    'Alguns saves não foram enviados ao RomM porque há conflitos com saves existentes.',
  'saves.waitingConfirm':
    'Alguns saves não foram enviados ao RomM porque “Perguntar antes de enviar saves ao RomM” está ligado.',
  'saves.sentAutomatically_one': 'Saves de {count} jogo enviados ao RomM',
  'saves.sentAutomatically_other': 'Saves de {count} jogos enviados ao RomM',
  'saves.sentAutomaticallyOne': 'Saves enviados ao RomM',
  'saves.remoteNewer': 'Mais recente no RomM',
  'saves.remoteNewerHint': 'O RomM tem uma cópia mais recente. Use Baixar saves para obtê-la.',
  'saves.remoteOnly': 'Não está neste dispositivo',
  'saves.remoteOnlyHint': 'Só no RomM. Use Baixar saves para obtê-lo.',
  'saves.otherEmulator': 'Incompatível',
  'saves.otherEmulatorHint': 'Gravado por outro emulador. Baixar saves não vai mexer nele.',
  'saves.fromDevice': 'de {device}',
  'saves.scopeLocal': 'deste dispositivo',
  'saves.scopeRemote': 'do RomM',
  'saves.empty': 'Nenhum save deste jogo, nem aqui nem no RomM.',
  'saves.emptyPlayable':
    'Nenhum save deste jogo, nem aqui nem no RomM. Jogue uma vez e o save aparecerá aqui.',
  'saves.nothingNewer': 'Nada mais recente no RomM',
  'saves.pulling': 'Baixando saves',
  'saves.pushing': 'Enviando saves',
  'saves.noLocalSaves': 'Nenhum save local para enviar',
  'saves.allInSync': 'O RomM já tem todos os saves daqui',
  'saves.pulled_one': '{count} arquivo baixado',
  'saves.pulled_other': '{count} arquivos baixados',
  'saves.pushed_one': '{count} arquivo enviado ao RomM',
  'saves.pushed_other': '{count} arquivos enviados ao RomM',
  'saves.nothingSent': 'Nada foi enviado',
  'saves.branched':
    'Outro dispositivo salvou primeiro, então o seu save foi guardado como uma ramificação no RomM e o save do outro dispositivo continua sendo o atual.',
  'saves.keepMine': 'Manter o meu',
  'saves.keepMineHint':
    'Torna o save deste dispositivo o atual no RomM. O save do outro dispositivo continua no histórico.',
  'saves.noAskAgain': 'Os saves serão enviados sem perguntar',
  'saves.deleted': '{file} excluído {where}',
  // -- o que um emulador não consegue sincronizar, e o que falta nele -------
  'saves.retrodeckPcsx2':
    'O RetroDECK dá ao PCSX2 um único memory card compartilhado por todos os jogos de PS2, então não há um arquivo de save só deste jogo. Converta o cartão em pasta nas configurações de memory card do PCSX2 para sincronizar os saves jogo a jogo. Os save states são sincronizados.',
  'saves.retrodeckDuckstation':
    'O RetroDECK dá ao DuckStation um único memory card compartilhado por todos os jogos de PS1, então não há um arquivo de save só deste jogo. Os save states são sincronizados.',
  'saves.pcsx2':
    'O PCSX2 mantém um único memory card compartilhado por todos os jogos de PS2, então não há um arquivo de save só deste jogo. Converta o cartão em pasta nas configurações de memory card do PCSX2 para sincronizar os saves jogo a jogo. Os save states são sincronizados.',
  'saves.pcsx2NoSerial':
    'Em um cartão do tipo pasta, o PCSX2 guarda os saves pelo serial contido na imagem do disco, que o RomMix consegue ler de uma imagem ISO, CSO ou CHD, mas não desta.',
  'saves.pcsx2Cards':
    'O PCSX2 tem mais de um cartão do tipo pasta aqui, e o RomMix não consegue saber em qual este jogo grava.',
  'saves.dolphin':
    'O Dolphin mantém um memory card de GameCube por região, compartilhado por todos os jogos, então não há um arquivo de save só deste jogo. Os save states são sincronizados.',
  'saves.primehack':
    'O PrimeHack mantém um único memory card para todos os jogos, então não há um arquivo de save só deste jogo. Os save states são sincronizados.',
  'saves.ppsspp':
    'O PPSSPP guarda os saves pelo ID do jogo contido na imagem do disco, que o RomMix consegue ler de uma imagem ISO, CSO ou CHD, mas não desta.',
  'saves.rpcs3':
    'O RPCS3 guarda os saves pelo ID de título do PS3, e não pelo nome da ROM, e o RomMix não consegue associá-lo a este jogo.',
  'saves.cemu':
    'O Cemu guarda os saves pelo ID de título do Wii U, e não pelo nome da ROM, e o RomMix não consegue associá-lo a este jogo.',
  'saves.vita3k':
    'O Vita3K guarda os saves pelo ID de título do Vita, e não pelo nome da ROM, e o RomMix não consegue associá-lo a este jogo.',
  'saves.xenia':
    'O Xenia guarda os saves pelo ID de título do Xbox 360, e não pelo nome da ROM, e o RomMix não consegue associá-lo a este jogo.',
  'saves.flycast':
    'O Flycast mantém memory cards VMU compartilhados por todos os jogos de Dreamcast, então não há um arquivo de save só deste jogo. Os save states são sincronizados.',
  'saves.xemu':
    'O Xemu mantém um único disco rígido de Xbox emulado para todos os jogos, então não há um arquivo de save só deste jogo.',
  'saves.xroar': 'O XRoar não grava saves de bateria; só os save states são sincronizados.',
  'saves.shadps4NoData': 'O RomMix não encontrou onde o shadPS4 guarda os dados de save.',
  'saves.shadps4NoSerial':
    'Este jogo não informa um serial de PS4, então o RomMix não consegue saber qual das pastas de save do shadPS4 é a dele.',
  'setup.edenRoms': 'Adicione a pasta de ROMs do RomMix ao Eden: File → Game Directories.',
  'setup.edenFirmware':
    'Instale o firmware no Eden: Tools → Install Firmware. As chaves são copiadas para você.',
  'setup.edenControls': 'Configure seu controle no Eden: Emulation → Configure → Controls.',
  'setup.edenExitConfirm':
    'Desative a confirmação de saída do Eden: Emulation → Configure → General → Confirm before stopping emulation → Never ask.',
  'setup.edenStaging':
    'Instale o firmware no Eden: Tools → Install Firmware, apontando para o arquivo abaixo.',
  'setup.eglantineRoms':
    'Adicione a pasta de ROMs do RomMix ao Eglantine: File → Game Directories.',
  'setup.eglantineMigration':
    'Abra o Eglantine uma vez e responda à pergunta sobre migração de dados, ou um jogo iniciado pelo RomMix ficará esperando por ela.',
  'setup.eglantineControls':
    'Configure seu controle no Eglantine: Emulation → Configure → Controls.',
  'setup.eglantineExitConfirm':
    'Desative a confirmação de saída do Eglantine: Emulation → Configure → General → Confirm before stopping emulation → Never ask.',
  'setup.shadps4Roms':
    'Adicione a pasta de ROMs do RomMix ao shadPS4, para a lista de jogos dele encontrar o que você baixar.',

  'saves.wiiNoGameId':
    'O {emulator} guarda os saves de Wii pelo ID do jogo contido na imagem do disco, que o RomMix não consegue ler desta.',
  'saves.switchNoTitleId':
    'O RomMix não conseguiu ler o ID de título deste jogo, que é como o {emulator} nomeia a pasta de save. Uma ROM com o ID de título no nome do arquivo, ou um NSP ou XCI sem modificações, resolve isso automaticamente.',
  'saves.switchNoProfile':
    'O {emulator} ainda não tem um perfil de usuário, então não há onde colocar um save. Abra-o uma vez e crie um perfil.',
  'saves.n3dsNoTitleId':
    'O {emulator} guarda os saves pelo ID de título do 3DS, e o RomMix não encontrou neste arquivo nenhum que tenha saves. Conteúdo para download, títulos de sistema e homebrew .3dsx não têm.',

  // -- os detalhes de um jogo -----------------------------------------------

  'details.company': 'Empresa',
  'details.series': 'Série',
  'details.genres': 'Gênero',
  'details.released': 'Lançamento',
  'details.players': 'Jogadores',
  'details.modes': 'Modos',
  'details.regions': 'Região',
  'details.revision': 'Revisão',
  'details.languages': 'Idiomas',
  'details.tags': 'Tags',
  'details.lastPlayed': 'Jogado pela última vez',
  'details.played': 'Tempo de jogo',
  'details.toBeat': 'Tempo para zerar',
  'details.installedTo': 'Instalado em',
  'details.systemFolder': 'Pasta do sistema',
  'details.downloadedFor': 'Baixado para',
  'details.onDisk': 'No disco',
  'details.downloaded': 'Baixado',
  'details.romMixFolder': 'Pasta do próprio RomMix',
  'details.empty': 'O RomM não sabe mais nada sobre este jogo.',

  'files.tagBoth': 'Ambos',
  'files.tagServer': 'RomM',
  'files.tagDevice': 'Dispositivo',
  'files.hintBoth': 'No servidor e neste dispositivo.',
  'files.hintServer': 'Somente no servidor.',
  'files.hintDevice': 'Somente neste dispositivo. O RomM não o lista.',
  'files.addNew_one': 'Baixar {count} arquivo novo',
  'files.addNew_other': 'Baixar {count} arquivos novos',
  'files.empty': 'O RomM não lista arquivos para este jogo, e não há nenhum neste dispositivo.',
  'shots.empty': 'O RomM não tem capturas de tela deste jogo.',
  'shots.view': 'Ver',
  'shots.previous': 'Captura anterior',
  'shots.next': 'Próxima captura',
  'shots.position': '{index} de {total}',
  'manual.previous': 'Página anterior',
  'manual.next': 'Próxima página',
  'manual.read': 'Ler',
  'manual.missing': 'O RomM não tem o manual deste jogo.',
  'manual.offline':
    'O manual está no seu servidor. Ele volta quando o RomMix conseguir acessá-lo de novo.',
  'achievements.progress': '{earned} de {total} conquistadas · {points} de {totalPoints} pontos',
  'achievements.notLinked':
    'Adicione seu nome do RetroAchievements à sua conta do RomM para ver o que você conquistou.',
  'achievements.earnedIn':
    'As conquistas são obtidas no {emulator}, que precisa estar conectado ao RetroAchievements.',
  'achievements.earnedInEmulator':
    'As conquistas são obtidas no emulador, que precisa estar conectado ao RetroAchievements.',
  'achievements.empty': 'O RetroAchievements não tem nada para este jogo.',
  'achievements.points_one': '{count} ponto',
  'achievements.points_other': '{count} pontos',
  'achievements.earned': 'Conquistada',
  'achievements.locked': 'Bloqueada',

  // -- configurações --------------------------------------------------------

  'settings.tabGeneral': 'Geral',
  'settings.tabGames': 'Jogos',
  'settings.tabSystem': 'Sistema',

  'settings.server': 'Servidor',
  'settings.address': 'Endereço',
  'settings.signedInAs': 'Conectado como',
  'settings.rommVersion': 'Versão do RomM',
  'settings.missingScopes':
    'Este login não tem permissões de que o RomMix precisa: {scopes}. Entre de novo para concedê-las.',
  'settings.disconnect': 'Desconectar',
  'settings.disconnected': 'Desconectado do RomM',
  'settings.interface': 'Interface',
  'settings.sounds': 'Sons de navegação',
  'settings.soundsHint':
    'Um clique discreto quando o destaque se move, e quando você escolhe ou volta.',
  'settings.scaleHint': 'Automático segue a tela: o dobro do tamanho em uma TV 4K.',
  'settings.language': 'Idioma',
  'settings.languageHint': 'Automático segue o idioma configurado nesta máquina.',
  'settings.dateFormat': 'Formato de data',
  'settings.dateFormatHint':
    'Como todas as datas são escritas — {example}. A hora é sempre no formato de 24 horas.',
  'settings.date.dmy': 'Dia primeiro',
  'settings.date.mdy': 'Mês primeiro',
  'settings.date.iso': 'ISO 8601',
  'settings.date.language': 'Seguir o idioma',
  'settings.theme': 'Tema',
  'settings.themeHint': 'As cores usadas em toda a interface.',
  'settings.themeBody': 'A tela ao fundo é exibida com o tema que estiver em destaque.',
  'settings.themeCurrent': 'Em uso',
  'settings.theme.midnight': 'Meia-noite',
  'settings.theme.daylight': 'Luz do dia',
  'settings.theme.lamplight': 'Luz de abajur',
  'settings.theme.atari': 'Atari 2600',
  'settings.theme.c64': 'Commodore 64',
  'settings.theme.spectrum': 'ZX Spectrum',
  'settings.theme.famicom': 'Famicom',
  'settings.theme.macintosh': 'Macintosh',
  'settings.theme.amiga': 'Amiga',
  'settings.theme.megadrive': 'Mega Drive',
  'settings.theme.gameboy': 'Game Boy',
  'settings.theme.superfamicom': 'Super Famicom',
  'settings.theme.virtualboy': 'Virtual Boy',
  'settings.theme.dreamcast': 'Dreamcast',
  'settings.theme.vmu': 'VMU',
  'settings.theme.gamecube': 'GameCube',
  'settings.theme.crt': 'CRT',
  'settings.theme.arcade': 'Fliperama',
  'settings.theme.paper': 'Papel',
  'settings.theme.contrast': 'Alto contraste',
  'themes.noticeTitle': 'O RomMix agora tem temas',
  'themes.noticeBody':
    'A interface pode ser exibida em outras cores — um tema claro ou um inspirado em um console. Cada um aparece na tela antes de você confirmar.',
  'themes.noticeChoose': 'Escolher um tema',
  'themes.noticeLater': 'Agora não',
  'settings.support': 'Apoiar o RomMix',
  'settings.supportBody': 'O RomMix é gratuito e sempre será. Você pode me pagar um café.',
  'settings.buyCoffee': 'Pagar um café',
  'settings.scanOrOpen': 'Escaneie com o celular, ou abra em um navegador nesta máquina.',
  'settings.application': 'Aplicativo',
  'settings.toggleFullscreen': 'Alternar tela cheia',

  'settings.gamesOnDisk': 'Jogos no disco',
  'settings.storageToRomMix':
    'Novos downloads vão para a pasta do RomMix — adicione-a a cada emulador',
  'settings.storageToEmulator': 'Novos downloads vão para a pasta de cada emulador',
  'settings.sharedFolderNote':
    'Os jogos são gravados em {path}/roms/<system>. Os que já foram baixados para a pasta de um emulador ficam lá e são oferecidos para download de novo; volte a opção e eles reaparecem.',
  'settings.saveSync': 'Sincronização de saves',
  'settings.syncSaves': 'Sincronizar saves do jogo',
  'settings.syncSavesHint':
    'Quando desligado, eles nunca são baixados nem enviados. Ficam neste dispositivo.',
  'settings.syncStates': 'Sincronizar save states',
  'settings.syncStatesHint':
    'Desligue se outra ferramenta já os sincroniza, ou se seus dispositivos usam versões diferentes de um core.',
  'settings.syncDown': 'Baixar saves mais recentes antes de jogar',
  'settings.syncDownHint':
    'Só quando forem realmente mais recentes. As últimas cópias locais ficam guardadas na pasta do RomMix.',
  'settings.syncUp': 'Enviar saves depois de jogar',
  'settings.syncUpHint': 'Só é enviado o que a sessão gravou.',
  'settings.confirmPush': 'Perguntar antes de enviar saves ao RomM',
  'settings.confirmPushHint': 'Mostra o que será enviado antes de enviar.',
  'settings.confirmUninstall': 'Perguntar antes de excluir um jogo baixado',
  'settings.confirmUninstallHint': 'Sem isso, um único toque exclui o download.',

  'emulators.explainer':
    'O que o RomMix encontrou aqui, em ordem de preferência. Uma plataforma deixada em Padrão usa o primeiro emulador instalado que a suporta.',
  'emulators.platforms': 'Plataformas',
  'emulators.platformsExplainer':
    'Qual emulador roda cada plataforma da sua biblioteca. Mude um e o RomMix usa a sua escolha só para aquela plataforma — e avisa se ele não estiver instalado, em vez de substituí-lo.',

  // -- um emulador ----------------------------------------------------------

  'emulator.notChecked': 'Não verificado',
  'emulator.installed': 'Instalado',
  'emulator.needsSetup': 'Precisa de configuração',
  'emulator.notInstalled': 'Não instalado',
  'emulator.kindFlatpak': 'Flatpak',
  'emulator.kindBinary': 'Programa',
  'emulator.kindAppImage': 'AppImage',
  'emulator.kindScripts': 'Inicializadores',
  'emulator.groupGeneral': 'Geral',
  'emulator.groupFolders': 'Pastas',
  'emulator.platforms_one': '{count} plataforma',
  'emulator.platforms_other': '{count} plataformas',
  'emulator.homepage': 'Site',
  'emulator.version': 'Versão',
  'emulator.home': 'Pasta principal',
  'emulator.roms': 'ROMs',
  'emulator.saves': 'Saves',
  'emulator.bios': 'BIOS',
  'emulator.notFound': 'não encontrado',
  'emulator.setByYou': '(definido por você)',
  'emulator.homeFolder': 'Pasta principal',
  'emulator.homeFolderHint':
    'ROMs, saves, save states e BIOS são lidos de dentro desta pasta. Deixe em branco para voltar a encontrá-la automaticamente.',
  'emulator.useThisFolder': 'Usar esta pasta',
  'emulator.changeVersion': 'Mudar versão',
  'emulator.run': 'Executar',
  'emulator.movedUp': '{name} movido para cima',
  'emulator.movedDown': '{name} movido para baixo',
  'emulator.rootSet': '{name} será lido de {path}',
  'emulator.rootCleared': 'A pasta do {name} voltou a ser encontrada automaticamente',
  'emulator.installedTitle': '{name} está instalado',
  'emulator.setupTitle': 'Configurar {name}',
  'emulator.setupSteps': 'Etapas de configuração',
  'emulator.setupIntro':
    'O que falta fica dentro do próprio {name} — o RomMix não consegue fazer isso de fora nem verificar se foi feito:',
  'emulator.contactingFlathub': 'Contatando o Flathub…',
  'emulator.installTitle': 'Instalar {name}',
  'emulator.fromFlathub': '{appId}, do Flathub',
  'emulator.buildIntoRomMix': 'a compilação que você escolher, na pasta do próprio RomMix',
  'emulator.locateName': 'AppImage nesta máquina',
  'emulator.locateDetail': 'um que você já baixou, escolhido entre os seus arquivos',
  'emulator.locateTitle': 'Escolha o AppImage do {name}',
  'emulator.manualInstall': 'O {name} precisa ser instalado manualmente.',
  'emulator.manualInstallFrom':
    'O {name} precisa ser instalado manualmente, a partir de {homepage}.',
  'emulator.reasonNotInstalled': '{name} não está instalado.',
  'emulator.reasonNotRun': '{name} ainda não foi aberto, então as pastas dele não existem.',

  'platforms.connectFirst': 'Conecte-se ao RomM para ver as plataformas da sua biblioteca.',
  'platforms.noneCovers': 'Nenhum emulador suporta esta plataforma',
  'platforms.noneInstalled': 'Nenhum instalado',
  'platforms.meta_one': '{system} · {count} jogo',
  'platforms.meta_other': '{system} · {count} jogos',
  'platforms.defaultNamed': '{name} (padrão)',
  'platforms.dialogTitle': 'O que roda {platform}?',
  'platforms.useDefault': 'Padrão',
  'platforms.inUse': 'Em uso',

  // -- escolher uma compilação para instalar --------------------------------

  'host.flatpakExited': 'A instalação do Flatpak parou sem dizer o motivo (código {code}).',
  'install.installing': 'Instalando {name}',
  'install.title': 'Instalar {name}',
  'install.flow': 'Instalando um emulador',
  'install.whichEmulator': 'Qual emulador?',
  'install.whichEmulatorFor': 'Jogos de {platform} rodam em qualquer um destes.',
  'install.chooseEmulator': 'Escolher este emulador',
  'install.whichMethod': 'Como ele deve ser instalado?',
  'install.chooseMethod': 'Instalar desta forma',
  'install.failedTitle': 'Não foi possível instalar {name}',
  'install.nothingElse': 'Nada mais a configurar — {name} está pronto.',
  'install.noBuilds': 'Nenhuma compilação foi publicada para esta máquina.',
  'install.whichVersion': 'Qual versão?',
  'install.publishedAt': 'Publicado em {url}.',
  'install.latest': 'Mais recente',
  'install.installed': 'Instalada',
  'install.prerelease': 'Pré-lançamento',
  'install.noDate': 'sem data de publicação',
  'install.builds_one': '{count} compilação para esta máquina',
  'install.builds_other': '{count} compilações para esta máquina',
  'install.chooseVersion': 'Escolher esta versão',
  'install.chooseBuild': 'Instalar esta compilação',
  'install.whichBuild':
    'Escolha a compilação adequada ao seu hardware. Na dúvida, a de nome mais simples é a de uso geral.',

  // -- as atualizações do próprio RomMix ------------------------------------

  'update.label': 'Novas versões do RomMix',
  'update.policyAuto': 'Automático',
  'update.policyNotify': 'Avisar',
  'update.policyOff': 'Desligado',
  'update.hintAuto':
    'Novas versões são baixadas em segundo plano e usadas na próxima vez que o RomMix abrir.',
  'update.hintNotify': 'O RomMix avisa quando sai uma nova versão e espera você baixá-la.',
  'update.hintOff': 'O RomMix nunca procura sozinho. O botão abaixo continua funcionando.',
  'update.prereleases': 'Versões candidatas',
  'update.prereleasesHint':
    'Versões de teste, marcadas como 1.0.0-rc.1. Saem antes da versão final e foram menos usadas.',
  'update.installed': 'Instalada',
  'update.installedBuild': '{version} · {commit}',
  'update.newestPublished': 'Última publicada',
  'update.checking': 'verificando…',
  'update.notCheckedYet': 'ainda não verificado',
  'update.lastChecked': 'Última verificação',
  'update.available': 'RomMix {version} está disponível.',
  'update.availableAutoLine': '{version} Está sendo baixado agora.',
  'update.availableManualLine': '{version} Baixe quando quiser — nada é baixado até você mandar.',
  'update.availableBlockedLine': '{version} Baixe na página de lançamentos.',
  'update.readyLine':
    '{version} Será usado na próxima vez que o RomMix abrir, ou agora se você reiniciar.',
  'update.downloadingLine': 'Baixando RomMix {version}: {size}',
  'update.ready': 'RomMix {version} está pronto.',
  'update.upToDate': 'O RomMix está atualizado.',
  'update.checkNow': 'Verificar agora',
  'update.downloadVersion': 'Baixar {version}',
  'update.downloadAction': 'Baixar a nova versão',
  'update.restartNow': 'Reiniciar agora',
  'update.releasesPage': 'Página de lançamentos',
  'update.newest': 'RomMix {version} é a versão mais recente',
  'update.steamBlocked':
    'A Steam iniciou o RomMix e não deixa um programa reiniciar a si mesmo. Saia do RomMix e pressione Jogar de novo — a nova versão já está no lugar.',
  'update.noBuildForMachine': 'A versão {version} não tem compilação para esta máquina ({arch}).',
  'update.noVersionTag': 'O lançamento mais recente não tem etiqueta de versão',
  'update.noBuildCommit':
    'Esta compilação não traz um commit, então o RomMix não consegue distingui-la da versão canary.',
  'update.noCanaryCommit': 'A etiqueta canary não indica um commit.',
  'update.nothingToDownload': 'Não há nova versão para baixar',
  'update.nothingToRestartInto': 'Não há versão baixada para usar ao reiniciar',
  'update.devBuild': 'Esta é uma versão de desenvolvimento, então o RomMix não vai substituí-la.',
  'update.notAppImage':
    'O RomMix não foi iniciado a partir de um AppImage, então não pode substituir a si mesmo. Baixe a nova versão na página de lançamentos.',
  'update.cannotWrite':
    'O RomMix não consegue gravar em {dir}, então não pode substituir a si mesmo ali. Mova o AppImage para um lugar que seja seu, ou baixe a nova versão na página de lançamentos.',
  'update.noRoom': 'Não há espaço suficiente em {dir} para a nova versão.',
  'update.githubResponded': 'O GitHub respondeu {status}',
  'update.downloadFailed': 'Falha no download: {url} respondeu {status}',

  // -- a instalação em si ---------------------------------------------------

  'system.updates': 'Atualizações',
  'system.romMixFolder': 'Pasta do RomMix',
  'system.folderExplainer':
    'Configurações, credenciais, o índice de downloads e os emuladores que o RomMix instalou. Mova esta pasta para mover a instalação inteira.',
  'system.folder': 'Pasta',
  'system.folderHintEnv': 'Definida por ROMMIX_HOME, que prevalece sobre o que for escolhido aqui.',
  'system.folderHint':
    'Configurações, saves e a biblioteca offline são copiados. Jogos e emuladores instalados não são movidos.',
  'system.moveAndRestart': 'Mover e reiniciar',
  'system.folderMoved': 'Pasta do RomMix movida — reiniciando',
  'system.preflight': 'Verificação prévia',
  'system.flatpakAvailable': 'Flatpak disponível',
  'system.flathubSetUp': 'Flathub configurado',
  'system.flathubOnFirstInstall': 'não — adicionado na primeira instalação',
  'system.emulatorsInstalled': 'Emuladores instalados',
  'system.countOf': '{count} de {total}',
  'system.romsWritable': 'Pastas de ROMs graváveis',
  'system.freeSpace': 'Espaço livre',
  'system.freeOf': '{free} livres de {total} em {path}',
  'system.controller_one': 'Controle',
  'system.controller_other': 'Controles',
  'system.noController': 'nenhum detectado — pressione um botão nele',
  'system.logFile': 'Arquivo de log',
  'system.allReady': 'Tudo parece pronto para jogar.',
  'system.rerunCheck': 'Verificar de novo',
  'system.checkedReady': 'Verificado — tudo parece pronto para jogar',
  'system.checkedProblems_one': 'Verificado — {count} item para resolver',
  'system.checkedProblems_other': 'Verificado — {count} itens para resolver',

  'change.title': 'Mudar o emulador que roda isto?',
  'change.body':
    'Cada emulador guarda os próprios arquivos, e nada é transferido quando você troca:',
  'change.bios': 'Os arquivos de BIOS precisam ser instalados de novo para o novo emulador.',
  'change.gamesShared':
    'Os jogos ficam onde estão — na pasta do próprio RomMix, para a qual você aponta todos os emuladores.',
  'change.gamesPerEmulator':
    'Os jogos baixados ficam na pasta do emulador antigo e precisam ser baixados de novo.',
  'change.saves': 'Os saves ficam nas pastas do emulador antigo. Baixe-os do RomM depois da troca.',
  'change.confirm': 'Mudar',
  'change.confirmNoAsk': 'Mudar e não perguntar de novo',

  // -- o que a verificação prévia informa -----------------------------------

  'diagnostics.noFlatpak':
    'O flatpak não está instalado, então o RomMix não consegue encontrar nem instalar os emuladores distribuídos dessa forma. Instale-o pela sua distribuição e verifique de novo.',
  'diagnostics.noFlathub':
    'O Flathub não está configurado para o seu usuário, então ainda não há de onde instalar os emuladores em flatpak. O RomMix o adiciona na primeira vez que você instalar um, ou você mesmo pode adicioná-lo com: flatpak remote-add --user --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo',
  'diagnostics.noEmulatorSuggest':
    'Nenhum emulador encontrado. Instale o {name}, que cobre a maioria dos sistemas, na tela Emuladores.',
  'diagnostics.noEmulator': 'Nenhum emulador encontrado. Instale um na tela Emuladores.',
  'diagnostics.romsNotWritable':
    'Não é possível gravar na pasta de ROMs do {name}, {path}. Verifique as permissões, ou se o disco em que ela está foi montado.',
  'diagnostics.sharedFolder':
    'Os jogos são baixados para {path}. Adicione essa pasta aos diretórios de jogos de cada emulador, ou eles não listarão o que o RomMix baixou.',

  // -- as falhas que o processo principal informa ---------------------------

  'error.serverAddressEmpty': 'O endereço do servidor está vazio',
  'error.noServerConfigured': 'Nenhum servidor RomM configurado',
  'error.untrustedCertificate': 'O certificado de {url} não é confiável: {reason}',
  'error.selfSignedCertificate':
    '{url} usa um certificado autoassinado. Ative Aceitar certificados autoassinados para conectar.',
  'error.certificateExpired': 'O certificado expirou',
  'error.certificateNotYetValid': 'O certificado ainda não é válido',
  'error.certificateRefused': 'O certificado foi recusado',
  'error.cannotReach': 'Não foi possível acessar {url}: {reason}',
  'error.playerFailed': 'Não foi possível abrir o player do RomM: {reason}',
  'error.playerNotSignedIn': 'O RomM não aceitou o login do RomMix para o player',
  'error.savesNotFetched_one': 'Não foi possível baixar {count} save do RomM.',
  'error.savesNotFetched_other': 'Não foi possível baixar {count} saves do RomM.',
  'error.savesNotSent_one': 'Não foi possível enviar {count} save ao RomM.',
  'error.savesNotSent_other': 'Não foi possível enviar {count} saves ao RomM.',
  'error.serverTimedOut': 'O servidor RomM em {url} não respondeu a tempo.',
  'error.serverTooOld':
    'Este servidor RomM está na versão {version}. O RomMix precisa da {minimum} ou mais recente — atualize-o.',
  'error.notAuthorised': 'Não autorizado — entre de novo',
  'error.permissionDenied': 'Permissão negada: {detail}',
  'error.rommReturned': 'O RomM retornou {status}: {detail}',
  'error.wrongCredentials': 'Usuário ou senha incorretos',
  'error.sessionExpired': 'Sessão expirada — entre de novo',
  'error.downloadInterrupted':
    'A transferência do RomM foi interrompida repetidamente após {received} de {total}.',
  'error.power': 'A máquina recusou: {reason}',
  'error.powerUnavailable': 'Não é possível pedir isso a esta máquina.',
  'error.noRoom': 'Espaço insuficiente: {needed} necessários, {free} livres em {path}.',
  'error.unsafeName': '{name} não é um nome que o RomMix aceite gravar no disco.',
  'error.downloadNotPublished':
    '{name} não é o arquivo que foi publicado. Ele foi excluído em vez de instalado.',
  'error.downloadCorrupt': 'O que chegou não é o arquivo que o RomM tem, então foi descartado',
  'error.emptyResponseBody': 'O RomM retornou uma resposta vazia',
  'error.transferEndedEarly':
    'O download terminou antes de o arquivo inteiro chegar. Ele continuará de onde parou.',
  'error.saveEndedEarly': 'Só parte de {name} chegou do RomM, então nada foi alterado.',
  'error.saveTreeTooLarge':
    'Esta pasta de save é grande demais para ser enviada como um único arquivo.',
  'error.saveArchiveNotThisGame': 'O arquivo no RomM não contém pastas de save deste jogo.',
  'error.emptyAssetBody': 'Conteúdo do arquivo vazio',
  'error.credentialsRequired': 'Usuário e senha são obrigatórios',
  'error.tokenRequired': 'É necessário um token de API',
  'error.couldNotSignIn': 'Não foi possível entrar',

  'error.notDownloadedForEmulator':
    'Essa ROM não foi baixada para o emulador que esta plataforma usa',
  'error.notDownloadedYet': 'Essa ROM ainda não foi baixada',
  'error.downloadedForOther':
    'Esta cópia foi baixada para outro emulador. Baixe-a de novo para o que esta plataforma usa agora.',
  'error.noEmulatorForSystem': 'Nenhum emulador instalado consegue rodar "{system}".',
  'error.noEmulatorInstallOne':
    'Nenhum emulador instalado consegue rodar "{system}". Instale o {name} e tente de novo.',
  'error.noFolderMapping':
    'O RomMix não sabe a qual pasta "{platform}" corresponde. Adicione "{slug}" a systemOverrides no settings.json.',
  'error.noRomFolder': 'O RomMix não sabe onde o {name} guarda os jogos',

  'error.unknownEmulator': 'O RomMix não conhece um emulador chamado {id}',
  'error.emulatorNotInstalled': '{name} não está instalado',
  'error.cannotInstall': 'O RomMix não consegue instalar o {name} para você',
  'error.assetNotRunnable': '{asset} não é algo que o RomMix consiga executar',
  'error.assetWrongArch': '{asset} não foi compilado para esta máquina ({arch})',
  'error.notAFlatpak': '{name} não é distribuído como flatpak',

  'error.rootMustBeAbsolute': 'A pasta do RomMix precisa ser um caminho absoluto',
  'error.romMixHomeSet':
    'ROMMIX_HOME está definida e prevalece sobre a pasta escolhida aqui. Remova-a e reinicie o RomMix para mover a pasta pelas Configurações.',
  'error.onlyWebAddresses': 'O RomMix só abre endereços da web',

  'error.biosListFailed': 'Não foi possível ler os arquivos de BIOS no servidor: {reason}',
  'error.biosGone': 'Esse arquivo de BIOS não está mais no servidor',
  'error.biosNowhere': 'O RomMix não tem onde colocar esse arquivo de BIOS',

  'error.assetGone': '{file} não está mais lá para ser excluído',
  'error.assetNotLocal': '{file} não está neste dispositivo para ser excluído',
  'error.assetNotRemote': '{file} não está no RomM para ser excluído',

  'error.cannotAddFiles':
    'Este servidor RomM não consegue enviar um arquivo avulso. Atualize o RomM, ou desinstale o jogo e baixe-o de novo.',
  'error.gameInUse': 'Feche o jogo primeiro: os arquivos dele precisam ser movidos para uma pasta.',
  'error.folderTaken': '{path} já existe. Mova-o para outro lugar e tente de novo.',
  'error.emptyArchive': '{name} chegou como um arquivo compactado sem nada dentro.',
  'error.cannotOpenArchive': 'Não foi possível abrir o arquivo compactado',
  'error.badZipEntry': 'Entrada inválida no zip',
  'error.releasesResponded': '{api} respondeu {status}',
  'error.assetDownloadFailed': 'Falha no download: {url} respondeu {status}',
  'error.noAppImageInArchive': '{archive} não contém um AppImage',

  // -- iniciar um jogo ------------------------------------------------------

  'launch.installingCore': 'Instalando o core {core}…',
  'launch.installingCorePercent': 'Instalando o core {core}… {percent}%',
  'launch.alreadyRunning': 'Já há um jogo em execução',
  'launch.cannotRunSystem':
    'O {emulator} não consegue rodar "{system}". Escolha outro emulador para esta plataforma na tela Emuladores, ou instale um que a suporte.',
  'launch.launcherMissing':
    'O {emulator} não tem um inicializador instalado para "{system}". Adicione um pelo {emulator}, ou escolha outro emulador para esta plataforma na tela Emuladores.',
  'launch.stoppedBeforeStart': 'Interrompido antes de o jogo iniciar',
  'launch.syncWarning': 'Aviso da sincronização de saves: {details}',
  'launch.couldNotStartEmulator': 'Não foi possível iniciar o emulador: {reason}',
  'launch.couldNotStartNamed': 'Não foi possível iniciar {name}: {reason}',
  'launch.emulatorCrashed': 'O emulador foi encerrado no meio da execução ({signal}).',
  'launch.emulatorReported': 'O emulador informou: {detail}',
  'launch.quitImmediatelyDetail': 'O emulador fechou imediatamente: {detail}',
  'launch.quitImmediately': 'O emulador fechou imediatamente.',
  'launch.quitImmediatelySignal': 'O emulador foi encerrado imediatamente ({signal}).',
  'launch.quitImmediatelyCode': 'O emulador fechou imediatamente (código {code}).',
  'launch.emulatorQuitDetail': '{name} fechou imediatamente: {detail}',
  'launch.emulatorQuitCode': '{name} fechou imediatamente (código {code}).',

  'core.noneForMachine':
    'Nenhum core {core} foi publicado para esta máquina. Instale-o pelo Online Updater do próprio emulador.',
  'core.downloadFailed': 'Não foi possível baixar o core {core}: {url} respondeu {status}',
  'core.missingFile': 'O download do {core} não continha {file}',

  'host.addingFlathub': 'Adicionando o repositório Flathub…',
  'host.flathubFailed':
    'Não foi possível adicionar o repositório Flathub. Adicione-o manualmente com: flatpak remote-add --user --if-not-exists {remote} {repo}',
  'host.suspiciousAppId': 'Instalação recusada por ID de aplicativo suspeito: {appId}',
  'host.flatpakFailed': 'Não foi possível executar o flatpak: {reason}'
}
