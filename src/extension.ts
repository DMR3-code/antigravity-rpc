import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

// discord-rpc doesn't have official types in the main package, so we use require
const RPC = require('discord-rpc');

const brainDir = path.join(os.homedir(), '.gemini', 'antigravity-ide', 'brain');

let client: any;
let statusBarItem: vscode.StatusBarItem;
let agentStatus = '';
let agentTaskName = '';
let currentConversationId: string | null = null;
let watchedTaskFile: string | null = null;
let fileWatcher: boolean = false;
let sessionStartTime = Date.now();

export function activate(context: vscode.ExtensionContext) {
    console.log('Antigravity RPC is now active!');

    // Create status bar item
    statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
    statusBarItem.text = "$(broadcast) RPC: Connecting...";
    statusBarItem.show();
    context.subscriptions.push(statusBarItem);

    // Initialize RPC
    initRPC();

    // Register event listeners for activity updates
    context.subscriptions.push(
        vscode.window.onDidChangeActiveTextEditor(() => updateActivity()),
        vscode.workspace.onDidChangeTextDocument(() => updateActivity()),
        vscode.workspace.onDidChangeConfiguration((e) => {
            if (e.affectsConfiguration('antigravity-rpc')) {
                updateActivity();
            }
        })
    );

    // Watch for agent status changes
    watchAgentStatus();
}

function getConfig(key: string): boolean {
    return vscode.workspace.getConfiguration('antigravity-rpc').get<boolean>(key, true);
}

function watchAgentStatus() {
    // Initial check
    findActiveConversation();

    // Poll for conversation changes every 3.33 seconds
    setInterval(() => {
        if (getConfig('showAgentTasks')) {
            findActiveConversation();
        } else {
            // If disabled, clear agent status
            if (agentStatus || agentTaskName) {
                agentStatus = '';
                agentTaskName = '';
                updateActivity();
            }
        }
    }, 3330);
}

function findActiveConversation() {
    fs.readdir(brainDir, (err, items) => {
        if (err) {
            // It's possible the directory doesn't exist yet
            return;
        }

        // Filter for conversation directories (UUID format)
        const conversationDirs = items.filter(item => {
            const fullPath = path.join(brainDir, item);
            try {
                return fs.statSync(fullPath).isDirectory() &&
                    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(item);
            } catch (e) {
                return false;
            }
        });

        if (conversationDirs.length === 0) {
            return;
        }

        // Find the most recently modified task.md
        let mostRecentTime = 0;
        let mostRecentConversation: string | null = null;
        const STALE_THRESHOLD = 5 * 60 * 1000; // 5 minutes

        conversationDirs.forEach(dir => {
            const taskFile = path.join(brainDir, dir, 'task.md');
            try {
                const stats = fs.statSync(taskFile);
                if (stats.mtimeMs > mostRecentTime) {
                    mostRecentTime = stats.mtimeMs;
                    mostRecentConversation = dir;
                }
            } catch (e) {
                // task.md doesn't exist in this conversation, skip
            }
        });

        // Check if the most recent activity is stale
        if (Date.now() - mostRecentTime > STALE_THRESHOLD) {
            if (currentConversationId !== null) {
                // Clear status if we were tracking something
                currentConversationId = null;
                if (watchedTaskFile) {
                    fs.unwatchFile(watchedTaskFile);
                    watchedTaskFile = null;
                }
                agentStatus = '';
                agentTaskName = '';
                updateActivity();
            }
            return;
        }

        if (mostRecentConversation && mostRecentConversation !== currentConversationId) {
            // Switch to new conversation
            currentConversationId = mostRecentConversation;
            const newTaskFile = path.join(brainDir, mostRecentConversation, 'task.md');

            // Unwatch old file
            if (watchedTaskFile && fileWatcher) {
                fs.unwatchFile(watchedTaskFile);
            }

            // Watch new file
            watchedTaskFile = newTaskFile;
            checkStatusFile();

            fs.watchFile(watchedTaskFile, { interval: 1000 }, (curr, prev) => {
                if (curr.mtimeMs !== prev.mtimeMs) {
                    checkStatusFile();
                }
            });

            fileWatcher = true;
        } else if (mostRecentConversation && mostRecentConversation === currentConversationId) {
            // Same conversation — re-check the file on every poll so stale [/] tasks are cleared promptly
            checkStatusFile();
        }
    });
}

function checkStatusFile() {
    if (!watchedTaskFile || !getConfig('showAgentTasks')) return;

    fs.readFile(watchedTaskFile, 'utf8', (err, data) => {
        if (err) {
            // File might not exist yet
            return;
        }

        // Parse task.md sequentially to find the context of the active task
        const lines = data.split('\n');
        let activeTask = '';
        let taskName = '';

        let currentMainHeader = '';
        let currentSectionHeader = '';

        for (const line of lines) {
            const trimmedLine = line.trim();

            if (trimmedLine.startsWith('# ')) {
                currentMainHeader = trimmedLine.substring(2).trim();
                // Reset section header when a new main header is found
                currentSectionHeader = '';
            } else if (trimmedLine.startsWith('## ')) {
                currentSectionHeader = trimmedLine.substring(3).trim();
            } else if (trimmedLine.includes('[/]')) {
                // Found the active task
                const match = trimmedLine.match(/\[\/\]\s*(.*?)(?:<!--|$)/);
                if (match && match[1]) {
                    activeTask = match[1].trim();

                    // Use the most specific header available: Section > Main
                    taskName = currentSectionHeader || currentMainHeader;
                    break; // Stop after finding the first active task
                }
            }
        }

        let statusChanged = false;
        if (activeTask !== agentStatus) {
            agentStatus = activeTask;
            statusChanged = true;
        }
        if (taskName !== agentTaskName) {
            agentTaskName = taskName;
            statusChanged = true;
        }

        if (statusChanged) {
            updateActivity();
        }
    });
}

const clientId = '1510513707073929367'; // User's Discord Application ID


function initRPC() {
    client = new RPC.Client({ transport: 'ipc' });

    client.on('ready', () => {
        console.log('Discord RPC connected');
        statusBarItem.text = "$(check) RPC: Active";
        updateActivity();
    });

    client.on('disconnected', () => {
        statusBarItem.text = "$(error) RPC: Disconnected";
        setTimeout(initRPC, 10000); // Auto-reconnect
    });

    client.login({ clientId }).catch((err: any) => {
        console.error('Failed to connect to Discord:', err);
        statusBarItem.text = "$(error) RPC: Error";
        setTimeout(initRPC, 10000);
    });
}

function updateActivity() {
    if (!client) return;

    let details = 'Idle';
    let state = 'In Antigravity IDE';
    let smallImageKey = undefined;
    let smallImageText = undefined;
    
    // User configurations
    const showAgent = getConfig('showAgentTasks');
    const showFile = getConfig('showActiveFile');
    const showWorkspace = getConfig('showWorkspaceName');
    const showLines = getConfig('showLinesOfCode');
    const showTime = getConfig('showTimeElapsed');

    let editor = vscode.window.activeTextEditor;
    if (!editor && vscode.window.visibleTextEditors && vscode.window.visibleTextEditors.length > 0) {
        // Fallback to the first visible editor if activeTextEditor is undefined (e.g., when terminal is focused)
        editor = vscode.window.visibleTextEditors[0];
    }

    // Helper to get workspace name
    const getWorkspaceName = () => {
        if (editor) {
            const folder = vscode.workspace.getWorkspaceFolder(editor.document.uri);
            if (folder) return folder.name;
        } else if (vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders.length > 0) {
            return vscode.workspace.workspaceFolders[0].name;
        }
        return null;
    };

    let largeImageKey = 'antigravity_logo';
    let largeImageText = 'Antigravity IDE';

    // Priority: Agent Status > Editor Activity
    if (showAgent && (agentStatus || agentTaskName)) {
        if (agentTaskName && agentStatus) {
            details = `Task: ${agentTaskName}`;
            state = agentStatus;
        } else if (agentStatus) {
            details = 'Agent Active';
            state = agentStatus;
        } else if (agentTaskName) {
            details = 'Agent Active';
            state = agentTaskName;
        }

        largeImageKey = 'https://raw.githubusercontent.com/leonardssh/vscord/main/assets/icons/robot.png';
        largeImageText = 'AI Agent Working';
        smallImageKey = 'antigravity_logo';
        smallImageText = 'Antigravity IDE';
    } else if (showFile && editor) {
        // Active editor features
        const fileName = editor.document.fileName.split(/[\\\/]/).pop() || 'Unknown File';
        let language = editor.document.languageId;
        
        // Normalize VS Code specific language IDs to standard icon names
        const languageMap: { [key: string]: string } = {
            'jsonc': 'json',
            'typescriptreact': 'typescript',
            'javascriptreact': 'javascript',
            'scminput': 'txt',
            'git-commit': 'git'
        };
        if (languageMap[language]) {
            language = languageMap[language];
        }
        const lineCount = editor.document.lineCount;
        const cursorLine = editor.selection.active.line + 1;

        const wsName = getWorkspaceName();
        if (showWorkspace && wsName) {
            details = `In ${wsName}`;
        } else {
            details = `Working on ${fileName}`;
        }

        if (showLines) {
            state = `Editing ${fileName} - Line ${cursorLine}/${lineCount}`;
        } else {
            state = `Viewing ${fileName}`;
        }

        // Send the language ID as the key (e.g., 'javascript', 'typescript').
        // The user MUST upload an asset with this exact name to their Discord Developer Portal.
        largeImageKey = language;
        largeImageText = `Language: ${language}`;
        smallImageKey = 'antigravity_logo';
        smallImageText = 'Antigravity IDE';
    } else {
        const wsName = getWorkspaceName();
        if (showWorkspace && wsName) {
            details = `In ${wsName}`;
            state = 'Idling';
        } else {
            details = 'Idling';
            state = 'In Antigravity IDE';
        }
        largeImageKey = 'vscode'; // Upload 'vscode' asset for idling
        largeImageText = 'Idling';
    }

    client.setActivity({
        details: details.substring(0, 128), // Discord limit is 128 chars
        state: state.substring(0, 128),
        startTimestamp: showTime ? sessionStartTime : undefined,
        largeImageKey: largeImageKey,
        largeImageText: largeImageText,
        smallImageKey: smallImageKey,
        smallImageText: smallImageText,
        instance: false,
    }).catch((err: any) => console.error('Failed to update activity:', err));
}

export function deactivate() {
    if (client) {
        client.clearActivity().catch(() => {}).finally(() => client.destroy());
    }
    if (watchedTaskFile) {
        fs.unwatchFile(watchedTaskFile);
    }
}
