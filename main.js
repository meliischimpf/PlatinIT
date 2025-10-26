const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { exec } = require('child_process');
const axios = require('axios');
const vdf = require('vdf-parser');
const config = require('./config');

let mainWindow;

// Función para encontrar la instalación de Steam
function findSteamInstallation() {
    const steamPaths = [
        'C:\\Games\\Steam',
        path.join(process.env.ProgramFiles, 'Steam'),
        path.join(process.env['ProgramFiles(x86)'], 'Steam'),
        path.join(process.env.LOCALAPPDATA, 'Steam'),
        'C:\\Program Files\\Steam',
        'C:\\Program Files (x86)\\Steam'
    ];

    for (const steamPath of steamPaths) {
        try {
            if (fs.existsSync(steamPath)) {
                console.log('Steam encontrado en:', steamPath);
                return steamPath;
            }
        } catch (error) {
            console.error('Error al buscar Steam en', steamPath, ':', error);
        }
    }
    throw new Error('No se pudo encontrar la instalación de Steam. Asegúrate de que Steam esté instalado.');
}

// Obtener la lista de juegos de la biblioteca
async function getLibraryGames() {
    try {
        console.log('Buscando juegos en la biblioteca de Steam...');
        const steamPath = findSteamInstallation();
        console.log('Steam encontrado en:', steamPath);
        
        // Ruta al archivo de configuración de Steam
        const loginUsersPath = path.join(steamPath, 'config', 'loginusers.vdf');
        console.log('Buscando loginusers.vdf en:', loginUsersPath);
        
        if (!fs.existsSync(loginUsersPath)) {
            throw new Error('No se pudo encontrar el archivo de configuración de Steam. Asegúrate de haber iniciado sesión al menos una vez en Steam.');
        }
        
        // Leer el archivo de loginusers para obtener el ID de usuario
        const loginUsersData = fs.readFileSync(loginUsersPath, 'utf8');
        const loginUsers = vdf.parse(loginUsersData);
        
        if (!loginUsers || !loginUsers.users) {
            throw new Error('No se pudo leer la información de usuarios de Steam.');
        }
        
        // Obtener el primer usuario (el que está actualmente conectado)
        const userId = Object.keys(loginUsers.users)[0];
        if (!userId) {
            throw new Error('No se pudo encontrar un usuario de Steam activo.');
        }
        
        // Leer el archivo de biblioteca compartida
        const libraryFoldersPath = path.join(steamPath, 'steamapps', 'libraryfolders.vdf');
        console.log('Buscando libraryfolders.vdf en:', libraryFoldersPath);
        
        if (!fs.existsSync(libraryFoldersPath)) {
            throw new Error('No se pudo encontrar el archivo de bibliotecas de Steam. Asegúrate de tener al menos una biblioteca configurada.');
        }
        
        // Leer el archivo libraryfolders.vdf
        const libraryData = fs.readFileSync(libraryFoldersPath, 'utf8');
        const libraryVdf = vdf.parse(libraryData);
        
        if (!libraryVdf || !libraryVdf.libraryfolders) {
            throw new Error('No se pudo leer la información de la biblioteca de Steam.');
        }
        
        const games = [];
        const seenAppIds = new Set();
        const installedGames = new Map();
        
        // Primero, obtener los juegos instalados localmente
        for (const [key, library] of Object.entries(libraryVdf.libraryfolders)) {
            if (key === 'contentstatsid' || key === 'TimeNextStatsReport') continue;
            
            const libraryPath = library.path.replace(/\\\\/g, '\\');
            const appsPath = path.join(libraryPath, 'steamapps');
            
            if (!fs.existsSync(appsPath)) continue;
            
            // Buscar archivos appmanifest_*.acf para juegos instalados
            const appManifests = fs.readdirSync(appsPath)
                .filter(file => file.startsWith('appmanifest_') && file.endsWith('.acf'));
            
            console.log(`Encontrados ${appManifests.length} juegos instalados en ${appsPath}`);
            
            // Procesar cada manifiesto de aplicación instalada
            for (const manifestFile of appManifests) {
                try {
                    const manifestPath = path.join(appsPath, manifestFile);
                    const manifestData = fs.readFileSync(manifestPath, 'utf8');
                    const manifest = vdf.parse(manifestData);
                    
                    if (manifest && manifest.AppState) {
                        const appId = manifest.AppState.appid;
                        const name = manifest.AppState.name;
                        
                        if (appId && name) {
                            installedGames.set(appId.toString(), {
                                name: name,
                                installed: true,
                                installDir: manifest.AppState.installdir || '',
                                libraryPath: libraryPath
                            });
                        }
                    }
                } catch (error) {
                    console.error(`Error al procesar el archivo ${manifestFile}:`, error);
                }
            }
        }
        
        // Ahora, obtener la lista completa de juegos de la biblioteca usando la API de Steam
        try {
            const config = require('./config');
            if (!config.STEAM_API_KEY) {
                console.warn('No se encontró una clave de API de Steam. No se pueden obtener los juegos no instalados.');
                throw new Error('Se requiere una clave de API de Steam para ver los juegos no instalados.');
            }
            
            console.log('Obteniendo lista completa de juegos de la biblioteca de Steam...');
            const response = await axios.get(
                'https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/',
                {
                    params: {
                        key: config.STEAM_API_KEY,
                        steamid: userId,
                        include_appinfo: 1,
                        include_played_free_games: 1,
                        format: 'json'
                    },
                    timeout: 10000
                }
            );
            
            if (response.data && response.data.response && response.data.response.games) {
                console.log(`Se encontraron ${response.data.response.games.length} juegos en la biblioteca de Steam`);
                
                // Procesar los juegos de la biblioteca
                for (const game of response.data.response.games) {
                    const appId = game.appid.toString();
                    const installedGame = installedGames.get(appId);
                    
                    games.push({
                        appId: appId,
                        name: game.name || `Juego ${appId}`,
                        installed: !!installedGame,
                        playtime_forever: game.playtime_forever || 0,
                        img_icon_url: game.img_icon_url || '',
                        has_community_visible_stats: game.has_community_visible_stats || false,
                        playtime_windows_forever: game.playtime_windows_forever || 0,
                        playtime_mac_forever: game.playtime_mac_forever || 0,
                        playtime_linux_forever: game.playtime_linux_forever || 0,
                        installDir: installedGame ? installedGame.installDir : '',
                        libraryPath: installedGame ? installedGame.libraryPath : ''
                    });
                }
                
                console.log(`Se agregaron ${games.length} juegos a la biblioteca`);
                return games;
            } else {
                console.warn('No se pudo obtener la lista de juegos de la biblioteca de Steam. Usando solo juegos instalados.');
            }
        } catch (error) {
            console.error('Error al obtener la lista de juegos de la biblioteca de Steam:', error.message);
            console.warn('Usando solo juegos instalados');
        }
        
        // Si no se pudo obtener la lista de la API, usar solo los juegos instalados
        for (const [appId, game] of installedGames.entries()) {
            games.push({
                appId: appId,
                name: game.name,
                installed: true,
                playtime_forever: 0,
                installDir: game.installDir,
                libraryPath: game.libraryPath
            });
        }
        return games;
        
        console.log(`Se encontraron ${games.length} juegos en la biblioteca de Steam`);
        return games;
    } catch (error) {
        console.error('Error al obtener la biblioteca de juegos:', error);
        throw error;
    }
}

// Crear la ventana principal
function createWindow() {
    mainWindow = new BrowserWindow({
        width: 1200,
        height: 800,
        webPreferences: {
            nodeIntegration: true,
            contextIsolation: false
        },
        frame: false,
        transparent: true,
        resizable: true,
        icon: path.join(__dirname, 'assets', 'icon.png')
    });

    // Cargar el archivo HTML principal
    mainWindow.loadFile('index.html');

    // Abrir las herramientas de desarrollo
    mainWindow.webContents.openDevTools();

    // Manejar el cierre de la ventana
    mainWindow.on('closed', () => {
        mainWindow = null;
    });

    // Manejar errores de carga
    mainWindow.webContents.on('did-fail-load', (event, errorCode, errorDescription) => {
        console.error('Error al cargar la ventana:', errorCode, errorDescription);
    });
    
    console.log('Ventana principal creada');
}

// Manejar la comunicación con el proceso de renderizado
ipcMain.handle('get-installed-games', async () => {
    try {
        console.log('Solicitud recibida: get-installed-games');
        const games = await getLibraryGames();
        console.log(`Enviando ${games.length} juegos al renderer`);
        return games;
    } catch (error) {
        console.error('Error al obtener juegos de la biblioteca:', error);
        return [];
    }
});

// Iniciar la aplicación
app.whenReady().then(createWindow);

// Salir cuando todas las ventanas estén cerradas
app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        app.quit();
    }
});

// Activar la aplicación cuando se hace clic en el icono del dock (macOS)
app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
    }
});