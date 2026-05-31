# Antigravity Discord RPC

A Discord Rich Presence integration for the Antigravity IDE. This extension displays your real-time coding activity and actively tracks AI Agent tasks straight on your Discord profile.

## Features

- **Agent Task Tracking**: Automatically reads the Antigravity `brain` directory and updates your Discord status with the exact task the AI Agent is currently working on.
- **Active File Display**: Shows the file you are currently editing, including the file name and language.
- **Workspace Name**: Displays the name of the project or workspace you are currently in.
- **Lines of Code**: Displays the total lines of code of your active file.
- **Time Elapsed**: Tracks the time spent in the current IDE session.

## Configuration

You can toggle features on or off in the VS Code Settings (`Ctrl+,`) under **Antigravity Discord RPC**:

- `antigravity-rpc.clientId`: Set your Discord Application Client ID. Change this to customize the name of the app shown on Discord.
- `antigravity-rpc.showActiveFile`: Toggle showing the active file.
- `antigravity-rpc.showAgentTasks`: Toggle tracking AI Agent tasks.
- `antigravity-rpc.showWorkspaceName`: Toggle showing the workspace name.
- `antigravity-rpc.showLinesOfCode`: Toggle showing the number of lines in the file.
- `antigravity-rpc.showTimeElapsed`: Toggle showing the time elapsed since the task/session started.
