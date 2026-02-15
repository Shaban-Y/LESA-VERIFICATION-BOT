require("dotenv").config();

const { Client, GatewayIntentBits, Partials, PermissionsBitField } = require("discord.js");

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildMessageReactions
    ],
    partials: [Partials.Channel, Partials.Message, Partials.Reaction]
});


// ADDED: BOT POWER STATE
let botEnabled = true;


// CHANNEL IDS
const TEAM_NAME_CHANNEL = "1453539406181961880";
const REG_CHANNEL_T12 = "1453539231459967016";
const REG_CHANNEL_T34 = "1457738175995973747";
const SLOTS_CHANNEL = "1453539950468399245";


// LIMITS
const MIN_PLAYERS = 4;
const MAX_PLAYERS = 7;


// STORAGE
const masterTeams = [];

const assignedTiers = {};

const forwardedTeams = new Set();

const slotsTier12 = new Set();
const slotsTier34 = new Set();

let masterThread = null;
let masterThreadMessage = null;


// ADDED: CLEAR CHANNEL FUNCTION
async function clearBotMessages(channelId) {

    const channel = await client.channels.fetch(channelId);

    let lastId = null;

    while (true) {

        const options = { limit: 100 };

        if (lastId) options.before = lastId;

        const messages = await channel.messages.fetch(options);

        if (messages.size === 0) break;

        for (const message of messages.values()) {

            if (message.author.id === client.user.id) {

                try {
                    await message.delete();
                } catch {}
            }
        }

        lastId = messages.last().id;
    }
}


// ADDED: SHUTDOWN FUNCTION
async function shutdownBot() {

    console.log("Shutdown initiated");

    botEnabled = false;

    masterTeams.length = 0;

    slotsTier12.clear();
    slotsTier34.clear();

    forwardedTeams.clear();

    for (const key in assignedTiers) {
        delete assignedTiers[key];
    }

    await clearBotMessages(TEAM_NAME_CHANNEL);
    await clearBotMessages(SLOTS_CHANNEL);

    console.log("Bot is now OFFLINE MODE");
}


// ADDED: POWER ON FUNCTION WITH FULL RESCAN
async function powerOnBot() {

    console.log("Power ON initiated");

    botEnabled = true;

    // Run full normal startup process
    await scanTeamNames();

    await createOrUpdateMasterThread();

    await rescanRegistrationChannels();

    await generateSlotsThreads();

    console.log("Bot is now ONLINE MODE and fully synced");
}


// EXTRACT TEAM NAME
function extractTeamName(text) {

    if (!text) return null;

    const match = text.match(/team\s*name\s*:\s*(.+)/i);

    if (!match) return null;

    return match[1].trim();
}


// NORMALIZE
function normalize(name) {

    return name.toLowerCase().replace(/\s+/g, "");
}


// EXISTS IN MASTER
function existsInMaster(name) {

    return masterTeams.some(
        t => normalize(t) === normalize(name)
    );
}


// SCAN CONFIRMED TEAMS CHANNEL
async function scanTeamNames() {

    masterTeams.length = 0;

    const channel = await client.channels.fetch(TEAM_NAME_CHANNEL);

    let lastId = null;

    while (true) {

        const options = { limit: 100 };

        if (lastId) options.before = lastId;

        const messages = await channel.messages.fetch(options);

        if (messages.size === 0) break;

        for (const message of messages.values()) {

            const team = extractTeamName(message.content);

            if (!team) continue;

            if (!existsInMaster(team))
                masterTeams.push(team);
        }

        lastId = messages.last().id;
    }

    console.log("Master teams loaded:", masterTeams.length);
}


// CREATE OR UPDATE MASTER THREAD
async function createOrUpdateMasterThread() {

    const channel = await client.channels.fetch(TEAM_NAME_CHANNEL);

    if (!masterThread) {

        const starter = await channel.send("MASTER TEAM LIST");

        masterThread = await starter.startThread({

            name: "MASTER TEAM LIST",
            autoArchiveDuration: 10080
        });

        masterThreadMessage = await masterThread.send("Loading...");
    }

    let text = "";

    masterTeams.forEach((team, i) => {

        text += `${i + 1}. ${team}\n`;
    });

    await masterThreadMessage.edit(text || "No teams found");
}


// FORWARD TO SLOTS CHANNEL
async function forwardToSlotsChannel(team, tier, players) {

    if (!botEnabled) return;

    const key = normalize(team);

    if (forwardedTeams.has(key)) return;

    const channel = await client.channels.fetch(SLOTS_CHANNEL);

    let text =
        `Team Name: ${team}\n` +
        `Tier: ${tier}\n\nPlayers:\n`;

    players.forEach(p => {

        text += `<@${p.id}>\n`;
    });

    await channel.send(text);

    forwardedTeams.add(key);

    assignedTiers[key] = tier;

    if (tier === "T1/T2")
        slotsTier12.add(team);

    if (tier === "T3/T4")
        slotsTier34.add(team);
}


// PROCESS LIVE REGISTRATION
async function processRegistration(message) {

    if (!botEnabled) return;

    if (message.author.bot) return;

    const channelId = message.channel.id;

    if (channelId !== REG_CHANNEL_T12 && channelId !== REG_CHANNEL_T34)
        return;

    const team = extractTeamName(message.content);

    if (!team) return;

    const players = message.mentions.users;

    if (!players || players.size === 0) return;

    if (players.size < MIN_PLAYERS || players.size > MAX_PLAYERS) {

        await message.react("⏳");
        return;
    }

    if (!existsInMaster(team)) {

        await message.react("⏳");
        return;
    }

    const tier =
        channelId === REG_CHANNEL_T12
            ? "T1/T2"
            : "T3/T4";

    await message.react("✅");

    await forwardToSlotsChannel(team, tier, players);
}


// FIXED RESCAN REGISTRATION CHANNELS
async function rescanRegistrationChannels() {

    if (!botEnabled) return;

    console.log("Rescanning registration channels...");

    slotsTier12.clear();
    slotsTier34.clear();

    for (const key in assignedTiers) {
        delete assignedTiers[key];
    }

    forwardedTeams.clear();

    const channels = [REG_CHANNEL_T12, REG_CHANNEL_T34];

    for (const id of channels) {

        const channel = await client.channels.fetch(id);

        let lastId = null;

        while (true) {

            const options = { limit: 100 };

            if (lastId) options.before = lastId;

            const messages = await channel.messages.fetch(options);

            if (messages.size === 0) break;

            for (const message of messages.values()) {

                const team = extractTeamName(message.content);

                if (!team) continue;

                const reaction = message.reactions.cache.get("✅");

                if (!reaction) continue;

                const tier =
                    id === REG_CHANNEL_T12
                        ? "T1/T2"
                        : "T3/T4";

                const players = message.mentions.users;

                await forwardToSlotsChannel(team, tier, players);
            }

            lastId = messages.last().id;
        }
    }

    console.log("Registration rescan complete");
}


// GENERATE NUMBERED SLOT THREADS
async function generateSlotsThreads() {

    if (!botEnabled) return;

    const channel = await client.channels.fetch(SLOTS_CHANNEL);

    const msg12 = await channel.send("T1/T2 Slots");

    const thread12 = await msg12.startThread({
        name: "T1/T2 Slots",
        autoArchiveDuration: 10080
    });

    let i = 1;
    let text12 = "";

    slotsTier12.forEach(team => {

        text12 += `${i}. ${team} — T1/T2\n`;
        i++;
    });

    await thread12.send(text12 || "None");


    const msg34 = await channel.send("T3/T4 Slots");

    const thread34 = await msg34.startThread({
        name: "T3/T4 Slots",
        autoArchiveDuration: 10080
    });

    let j = 1;
    let text34 = "";

    slotsTier34.forEach(team => {

        text34 += `${j}. ${team} — T3/T4\n`;
        j++;
    });

    await thread34.send(text34 || "None");
}


// COMMAND HANDLER
client.on("messageCreate", async message => {

    if (message.author.bot) return;

    const isAdmin = message.member.permissions.has(PermissionsBitField.Flags.Administrator);

    // ADDED COMMANDS
    if (message.content === "!shutdownbot" && isAdmin) {

        await shutdownBot();
        return;
    }

    if (message.content === "!poweronbot" && isAdmin) {

        await powerOnBot();
        return;
    }

    if (!botEnabled) return;

    if (message.content === "!rescanregs") {

        await rescanRegistrationChannels();
        await generateSlotsThreads();
        return;
    }

    await processRegistration(message);
});


// READY EVENT
client.once("ready", async () => {

    console.log("Bot ready:", client.user.tag);

    await scanTeamNames();
    await createOrUpdateMasterThread();

    await rescanRegistrationChannels();
    await generateSlotsThreads();

    console.log("System synced");
});


// LOGIN
client.login(process.env.TOKEN);

// Dummy server for Render Web Service
const http = require("http");

const PORT = process.env.PORT || 3000;

http.createServer((req, res) => {
    res.writeHead(200);
    res.end("Bot is running");
}).listen(PORT, () => {
    console.log(`Listening on port ${PORT}`);
});
