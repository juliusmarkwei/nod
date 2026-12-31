# Nod

Approve Claude Code prompts from your phone, through your own Telegram bot.

When Claude Code on your Mac needs permission or has a question, Nod sends it to you in Telegram. You tap an answer and Claude carries on.

```
shop: Allow Bash?
/Users/you/code/shop

Apply migrations and build
┌──────────────────────────────────────┐
│ pnpm prisma migrate deploy           │
└──────────────────────────────────────┘
To add a comment, send it before you tap a button.

[ ❌ Deny ]   [ ✅ Approve ]
```

## When it helps

You start a long task and walk away. Ten minutes later Claude stops to ask whether it can run a command, and it waits there until you get back to your desk. With Nod you can answer from wherever you are.

Claude Code has its own [Remote Control](https://code.claude.com/docs/en/remote-control), which does much more. Use that if you can. Nod is for when you can't, for example when your Team's owner hasn't turned it on.

## What you can do

- **Approve or deny** commands, file edits and plans.
- **Add a comment**, such as "use pnpm instead". Claude reads it and acts on it.
- **Answer questions** by tapping an option or typing your own answer.
- **Keep using your Mac.** The normal prompt still shows in the terminal, and the first answer counts.

If you don't answer, nothing is approved. If Nod isn't running, Claude Code works as usual.

## Install

You need a Mac, [Node.js](https://nodejs.org) 22.18 or newer, Claude Code and a Telegram account.

**1. Create a bot.** In Telegram, message [@BotFather](https://t.me/BotFather), send `/newbot` and choose a name. It gives you a token. Keep it private.

**2. Run this in your terminal:**

```sh
git clone https://github.com/juliusmarkwei/nod.git ~/.nod && node ~/.nod/scripts/setup.ts
```

**3. Paste the token**, then open the link it prints and tap **Start**.

That's it. There are no packages to install and nothing to build. If you see `Unknown file extension ".ts"`, update Node.js.

### Try it

```sh
claude --permission-mode manual "Use Bash to run: touch /tmp/nod-test.txt"
```

The request should show up in Telegram within a few seconds.

## What setup changes

- Adds three hooks to `~/.claude/settings.json`. Your other settings stay as they are, and a copy is saved as `settings.json.before-nod`.
- Adds a background service that starts when you log in (`~/Library/LaunchAgents/local.nod.plist`).
- Saves your bot token in `~/.nod/data`, readable only by your user account.

## Before you use it

- **Requests pass through Telegram.** That includes commands, file contents and plans, along with any secrets in them. Bot chats are not end-to-end encrypted. Check that this is OK for your work.
- **Anyone who can open your Telegram can approve requests.** Turn on its passcode lock and two-step verification.
- **Your Mac must be awake and online.**
- **In auto mode you'll see fewer requests**, because Claude Code only asks about some actions.

Nod only listens on your own Mac, and the bot ignores everyone except the account you paired.

## Update, fix or remove

```sh
# Update
git -C ~/.nod pull && launchctl kickstart -k gui/$(id -u)/local.nod

# See what went wrong
tail ~/.nod/data/nod.log

# Remove the hooks, the service and the saved token
node ~/.nod/scripts/setup.ts --remove
```

Run setup again to pair a different Telegram account, or if you move the folder or change your Node.js version. You'll need the bot token.

## How it works

Claude Code [hooks](https://code.claude.com/docs/en/hooks) send each permission request to a small server on your Mac and wait for the reply. The server passes the request to your bot, picks up your answer and hands it back to Claude Code.

It is written in TypeScript, which Node.js runs directly. To work on it, run `pnpm install`, then `pnpm test` to check types and run the tests.

## License

[MIT](LICENSE). Nod is an independent project, not made or endorsed by Anthropic or Telegram.
