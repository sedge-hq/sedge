---
title: Models
description: Sign in to an AI model provider, add an OpenAI-compatible endpoint, or run a model on your own computer.
---

sedge thinks with an AI model. Use an account or an API key you have, or run a model on your own
computer. The TUI, the app's chats and the daemon share the same logins and models, so you do this
once.

## Sign in to a provider

In the TUI, `/login` lists the providers. In the desktop app, the welcome asks for one the first
time, and Models lists all of them: Claude, ChatGPT, Gemini, GitHub Copilot, OpenRouter and about
forty more.

- **Sign in** uses your plan (such as Claude Pro or ChatGPT Plus). Your browser opens on the
  provider's own page, and the app goes on by itself when you're done there. If that can't work,
  because the browser is on another computer, press **Use a code instead**.
- **API key** takes a key you made on the provider's site. It's billed by use.

For ChatGPT, the app offers **Try another way** when signing in fails: an older login to the same
account.

Then choose sedge's default model. Agents, signals and channels use it unless they have their own
([Configuration](./configuration.md)). Chats have a default of their own: what a new chat starts on,
in the app and the TUI. Set it under Models → New chats in the app (or Settings → Models, first,
above sedge's default model), with its thinking level; a chat that's open and still empty moves to it
at once. When the two differ, the app says so beside them, and **Use sedge's** starts new chats on
sedge's default model too. One chat can change its own
model with `/model` in the TUI, or the model button by the message box in the app.

## Run a model on your own computer

Download a local model once to chat offline. It runs on your computer without a provider fee.
The model processes your messages here. Tools and connected services can still use the network.

### Chat offline with a local model

- In the app, choose **Models → Find a model**. During setup, choose **Review** beside the suggestion for your computer.
- In the TUI, use `/local-models`, or `/local-models coder` to search at once.

![Models: the ones that suit this computer, with their size, speed and what they can do](./screenshots/desktop-local-models.png)

Setup offers a local download only if sedge finds a good fit. It checks the computer's graphics
memory, disk space and the model's estimated speed. It looks for a general-purpose model with
tool support and at least 32,768 tokens of context, leaving space for the runtime and 2 GiB
of free disk. If there is no match or the catalog is unavailable, continue with a provider.
You can still browse local models here at any time.

### Find a good fit

Start with the suggestions, search by name or publisher, or paste a Hugging Face model address.
Filter by **size**, **type** (such as coding or vision) and **fit**. Choose **Smallest first** for
a quick download. **Fastest first** sorts by estimated speed. **Most downloaded** sorts by
popularity. In the terminal, choose **Filters**.

Scroll within a page or use **Next** and **Previous** to move through the results already loaded.
**Load more** fetches the next batch and keeps your filters. If nothing in the current batch
matches, try **Search further** or **Reset**. The count covers the models loaded so far.

Models come from [Hugging Face](https://huggingface.co/models?library=gguf).
The label next to each model estimates how it will run on this computer.

| Says          | Means                                                                                                                 |
| ------------- | --------------------------------------------------------------------------------------------------------------------- |
| **Runs well** | It fits with room to spare, and answers about as fast as you read, or faster.                                         |
| **Just fits** | It works, but little else fits in memory beside it.                                                                   |
| **Slow here** | It would be slower than reading, or has to run on the processor, as on most PCs without a graphics card of their own. |
| **Too big**   | It needs more memory than your computer has, so it can't be downloaded from the app.                                  |

Choose **Details** to see what a model can do, its estimated speed and its page on Hugging Face.
A token is about three quarters of a word. Once a model is installed, sedge can measure its speed.
Models marked **chat only** can answer questions. Choose **Tool use** if you want sedge to take
actions or build apps.

Most models come in several sizes. **Details → Choose size** shows the versions that match your
filters. The size and fit always refer to the same version. **Download** gets that version.
Smaller versions take less memory and can lose some accuracy.

### MLX on Apple silicon

sedge downloads and runs **GGUF** models on its own. You can also select **MLX** on Apple silicon
to browse models that need a separate app. Choose **How to use** and copy the model address.
In [LM Studio](https://lmstudio.ai/docs/app/basics/download-model), paste it in Discover, download
the model and load it. [Start the local server](https://lmstudio.ai/docs/developer/core/server)
under Developer, then return to sedge and choose **Connect**. In the terminal, use
`/endpoints http://localhost:1234/v1` if you kept the default port. LM Studio manages those
downloads. Memory fit for MLX is an estimate and speed depends on the app running the model.

### The download

It's done by sedge in the background: close the app or the TUI, and it goes on. Pause it, or restart
your computer, and it goes on from where it was when you say so. Every file is checked against the
checksum Hugging Face gives for it. **Cancel** discards the partial download. You can download the
same model again. The first download also brings
[llama.cpp](https://github.com/ggml-org/llama.cpp) (13 to 39 MB), which runs the models.

When it's here, sedge tries it once. If your computer can't run it, you're told then. If it can, it's
in the list of models everywhere, under **On this computer**, and becomes sedge's default when there
was none.

Models are in `~/.sedge/models`, llama.cpp in `~/.sedge/llama.cpp`. Delete a model in the app's
Models page or with `/local-models`.

### How it runs

While there are models, the daemon runs llama.cpp's server on a loopback address with a key of its
own, so no web page or other computer can use it. A model is loaded when something asks for it, which
takes a few seconds, and leaves memory after ten minutes without use. One is loaded at a time, and it
answers one request at a time: two agents on the same local model wait for each other.

On Macs, GGUF models run on the graphics chip. On Linux and Windows llama.cpp uses Vulkan when the graphics
card's driver has it, else the processor. To use your own build of llama.cpp (for CUDA, say), set
`SEDGE_LLAMA_SERVER` to its `llama-server`; `HF_ENDPOINT` points at a mirror of Hugging Face.

## Add an endpoint

Any server that speaks OpenAI's API can be used: your company's gateway, Azure OpenAI and Microsoft
Foundry, or Ollama, LM Studio, llama.cpp, Unsloth and vLLM on your computer or network.

- **In the app**: Models › Add an endpoint, or **Another endpoint** in the welcome.
- **In the TUI**: `/endpoints`, or `/endpoints https://api.example.com/v1` to add one at once.

![Add an endpoint: Azure OpenAI, Microsoft Foundry, Ollama, LM Studio, llama.cpp, Unsloth and vLLM to start from, and the name, address, key and models](./screenshots/desktop-endpoints.png)

Give it a name, its address and its API key, if it wants one. sedge asks it for its models, and they're in
the list of models everywhere. Name the models yourself when the server doesn't list them, or when you want
only a few of many. Adding one with the same name again replaces it: that's how to change its key, and how
to take up models it got since.

The key is kept with your other model keys (`~/.pi/agent/auth.json`, readable by you only), everything else
in `~/.sedge/endpoints.json`. A server on the internet has to use `https`.

### Servers on this computer

The ones that are running are listed as they are, to add with one press: Ollama, LM Studio, llama.cpp,
Unsloth, vLLM, Jan and Docker Model Runner, each where it usually listens. Start yours first; one on another
port can be added by its address.

| Server    | Its address                 | Key                                                |
| --------- | --------------------------- | -------------------------------------------------- |
| Ollama    | `http://localhost:11434/v1` | None                                               |
| LM Studio | `http://localhost:1234/v1`  | None (turn its server on, under Developer)         |
| llama.cpp | `http://localhost:9931/v1`  | None (older versions: port 8080)                   |
| Unsloth   | `http://localhost:8888/v1`  | Starts with `sk-unsloth-`: its Settings, under API |
| vLLM      | `http://localhost:8000/v1`  | Only if you started it with one                    |

Give the model 32K tokens of context or more in that program's settings. Agents send a lot at once, and
most of these start with less.

### Azure OpenAI and Microsoft Foundry

Both are the same kind of address. Paste your resource's (`https://<resource>.openai.azure.com` or
`https://<resource>.services.ai.azure.com`), a Foundry project's, or a whole deployment's from the portal.

- **With your Microsoft account**: install the
  [Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli), run `az login`, and leave the key
  empty. sedge finds your deployments and asks `az` for a token for each request, so nothing is stored. Your
  account needs the role Cognitive Services User on the resource. `SEDGE_AZ` says where `az` is when sedge
  doesn't find it.
- **With a key**: paste it, and name your deployments under Models. Azure doesn't list yours to a key.

### GitHub Copilot and Microsoft Copilot

GitHub Copilot is in the list of providers: sign in with your GitHub account.

Microsoft Copilot can't be used. Microsoft has no way for another program to use a personal Copilot, and the
one for work answers in text only, so sedge couldn't do anything with it.
