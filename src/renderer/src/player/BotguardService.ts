import { BotGuardClient, parseChallengeData } from 'bgutils-js/botguard'
import type { IBotguardClientSideBgChallenge, WebPoSignalOutput } from 'bgutils-js/shared-types'
import { WebPoMinter, createColdStartToken } from 'bgutils-js/webpo'

const WAA_REQUEST_KEY = 'O43z0dpjhgX20SCx4KAo'

class BotguardService {
  private botguardClient: BotGuardClient | undefined
  private initializationPromise: Promise<BotGuardClient | undefined> | null = null
  private integrityTokenBasedMinter: WebPoMinter | undefined
  private bgChallenge: IBotguardClientSideBgChallenge | undefined

  async init(): Promise<BotGuardClient | undefined> {
    if (this.isInitialized()) {
      return this.botguardClient
    }
    if (this.initializationPromise) {
      return this.initializationPromise
    }
    return this.setup()
  }

  private async setup(): Promise<BotGuardClient | undefined> {
    if (this.initializationPromise) {
      return this.initializationPromise
    }

    this.initializationPromise = this.initBotguard()
    try {
      this.botguardClient = await this.initializationPromise
      return this.botguardClient
    } finally {
      this.initializationPromise = null
    }
  }

  private async initBotguard(): Promise<BotGuardClient | undefined> {
    const createText = await window.tubio.waaRpcPost(
      'Create',
      JSON.stringify([WAA_REQUEST_KEY])
    )
    const challengeResponseData = JSON.parse(createText) as unknown[]
    this.bgChallenge = parseChallengeData(challengeResponseData)
    if (!this.bgChallenge) return undefined

    const interpreterJavascript =
      this.bgChallenge.interpreterJavascript
        ?.privateDoNotAccessOrElseSafeScriptWrappedValue

    if (!interpreterJavascript || !this.bgChallenge.interpreterHash) {
      return undefined
    }

    if (!document.getElementById(this.bgChallenge.interpreterHash)) {
      const script = document.createElement('script')
      script.type = 'text/javascript'
      script.id = this.bgChallenge.interpreterHash
      script.textContent = interpreterJavascript
      document.head.appendChild(script)
    }

    this.botguardClient = await BotGuardClient.create({
      globalObject: globalThis,
      globalName: this.bgChallenge.globalName,
      program: this.bgChallenge.program
    })

    const webPoSignalOutput: WebPoSignalOutput = []
    const botguardResponse = await this.botguardClient.snapshot({ webPoSignalOutput })

    const generateText = await window.tubio.waaRpcPost(
      'GenerateIT',
      JSON.stringify([WAA_REQUEST_KEY, botguardResponse])
    )
    const integrityTokenResponseData = JSON.parse(generateText) as unknown[]
    const integrityToken = integrityTokenResponseData[0]
    if (typeof integrityToken !== 'string' || !integrityToken) {
      return undefined
    }

    this.integrityTokenBasedMinter = await WebPoMinter.create(
      { integrityToken },
      webPoSignalOutput
    )

    return this.botguardClient
  }

  mintColdStartToken(contentBinding: string): string {
    return createColdStartToken(contentBinding)
  }

  async mintWebPoToken(contentBinding: string): Promise<string | undefined> {
    if (!this.isInitialized()) {
      await this.reinit()
    }
    if (!this.integrityTokenBasedMinter) return undefined
    return this.integrityTokenBasedMinter.mintAsWebsafeString(contentBinding)
  }

  isInitialized(): boolean {
    return Boolean(this.botguardClient && this.integrityTokenBasedMinter)
  }

  dispose(): void {
    if (this.botguardClient && this.bgChallenge) {
      void this.botguardClient.shutdown()
      this.botguardClient = undefined
      this.integrityTokenBasedMinter = undefined
      if (this.bgChallenge.interpreterHash) {
        document.getElementById(this.bgChallenge.interpreterHash)?.remove()
      }
    }
  }

  async reinit(): Promise<BotGuardClient | undefined> {
    if (this.initializationPromise) {
      return this.initializationPromise
    }
    this.dispose()
    return this.setup()
  }
}

export const botguardService = new BotguardService()
