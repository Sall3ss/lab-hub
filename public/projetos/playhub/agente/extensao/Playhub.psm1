# Playhub.psm1 - ponte do Playhub dentro do Playnite (Lab Hub, 29/12/2026).
#
# O que faz: grava DOIS ARQUIVOS LOCAIS para o agente do Playhub (playhub-agente.mjs) ler.
#   %APPDATA%\Playhub\biblioteca.json  os jogos: id, nome, plataforma, instalado, favorito,
#                                      tempo jogado, ultima vez e o caminho da capa e da arte
#                                      larga (fundo) no disco
#   %APPDATA%\Playhub\jogando.json     o jogo aberto agora (ou nenhum)
#
# O que NAO faz: nao acessa a internet, nao le login/token de plataforma nenhuma e nao muda
# nada no Playnite. Jogo oculto no Playnite fica fora da lista.
#
# Roda dentro do Playnite, na mesma linha da tela dele: por isso so escreve a lista, rapido.
# Reduzir capas e falar com a nuvem e trabalho do agente, fora do Playnite.
# Instalada pelo agente ("node playhub-agente.mjs instalar"); sai com "... remover".
# Autoria: Claude (Opus 5.5), Lab Hub.

$script:Pasta = Join-Path $env:APPDATA 'Playhub'

function Gravar($nome, $obj) {
    if (-not (Test-Path -LiteralPath $script:Pasta)) { New-Item -ItemType Directory -Path $script:Pasta | Out-Null }
    $json = ConvertTo-Json -InputObject $obj -Depth 4 -Compress
    $tmp = Join-Path $script:Pasta ($nome + '.tmp')
    [IO.File]::WriteAllText($tmp, $json, (New-Object Text.UTF8Encoding $false))
    Move-Item -LiteralPath $tmp -Destination (Join-Path $script:Pasta $nome) -Force
}

function ExportarBiblioteca() {
    try {
        # 1.1 (29/12): o PowerShell entrega a data "ultima vez" ja como data (sem o .Value);
        # o .Value dava erro e a lista inteira nao era gravada. E um jogo com problema agora
        # so fica de fora, em vez de derrubar a lista.
        $script:Falhas = 0
        $jogos = foreach ($g in $PlayniteApi.Database.Games) {
            if ($g.Hidden) { continue }
            try {
                $capa = $null
                if ($g.CoverImage -and -not ($g.CoverImage -match '^https?://')) {
                    $capa = $PlayniteApi.Database.GetFullFilePath($g.CoverImage)
                }
                # 1.2 (30/12): a arte larga, para o topo da pagina no visual de streaming.
                $fundo = $null
                if ($g.BackgroundImage -and -not ($g.BackgroundImage -match '^https?://')) {
                    $fundo = $PlayniteApi.Database.GetFullFilePath($g.BackgroundImage)
                }
                $plataforma = $null
                if ($g.Source) { $plataforma = $g.Source.Name }
                $ultima = $null
                if ($g.LastActivity) { $ultima = ([datetime]$g.LastActivity).ToUniversalTime().ToString('o') }
                [ordered]@{
                    id         = $g.Id.ToString()
                    nome       = $g.Name
                    plataforma = $plataforma
                    instalado  = [bool]$g.IsInstalled
                    favorito   = [bool]$g.Favorite
                    tempo_s    = [int64]$g.Playtime
                    ultima_vez = $ultima
                    capa       = $capa
                    fundo      = $fundo
                }
            } catch {
                $script:Falhas++
                if ($script:Falhas -le 3) { $__logger.Error("Playhub: jogo pulado ($($g.Name)): $($_.Exception.Message)") }
            }
        }
        Gravar 'biblioteca.json' ([ordered]@{
            versao    = 1
            gerado_em = (Get-Date).ToUniversalTime().ToString('o')
            playnite  = $PlayniteApi.Paths.ApplicationPath
            jogos     = @($jogos)
        })
    } catch {
        $__logger.Error("Playhub: nao gravei a lista: $($_.Exception.Message)")
    }
}

function GravarJogando($jogo) {
    try {
        $id = $null
        if ($jogo) { $id = $jogo.Id.ToString() }
        Gravar 'jogando.json' ([ordered]@{ id = $id; em = (Get-Date).ToUniversalTime().ToString('o') })
    } catch {
        $__logger.Error("Playhub: nao gravei o jogo aberto: $($_.Exception.Message)")
    }
}

# ---- eventos do Playnite (o nome da funcao e o que liga cada uma)
function OnApplicationStarted() { GravarJogando $null; ExportarBiblioteca }
function OnApplicationStopped() { GravarJogando $null }
function OnLibraryUpdated() { ExportarBiblioteca }
function OnGameInstalled() { param($evnArgs) ExportarBiblioteca }
function OnGameUninstalled() { param($evnArgs) ExportarBiblioteca }
function OnGameStarted() { param($evnArgs) GravarJogando $evnArgs.Game }
function OnGameStopped() { param($evnArgs) GravarJogando $null; ExportarBiblioteca }

# ---- menu do Playnite: "Playhub: mandar a lista agora"
function MandarAgora() {
    param($scriptMainMenuItemActionArgs)
    ExportarBiblioteca
    $PlayniteApi.Dialogs.ShowMessage('Lista gravada. O agente do Playhub manda para a nuvem em ate 1 minuto (se estiver ligado).', 'Playhub')
}

function GetMainMenuItems() {
    param($menuArgs)
    $item = New-Object Playnite.SDK.Plugins.ScriptMainMenuItem
    $item.Description = 'Playhub: mandar a lista agora'
    $item.FunctionName = 'MandarAgora'
    $item.MenuSection = '@'
    return $item
}
