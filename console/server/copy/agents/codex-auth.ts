import { bilingual } from '@dfs/contracts'

export const codexAuthCopy = bilingual({
  zh: {
    signedOut: 'Codex 未登录',
    loginLost: 'Codex 登录已失效',
    signInHint: '在设置的 Codex 分区点 Continue with ChatGPT 登录，或填 API key',
    signedOutHint: (
      codexSignedOut: string | number | null | undefined,
      codexSignInHint: string | number | null | undefined,
    ) => `${codexSignedOut}：${codexSignInHint}`,
    done: '登录完成',
    notDone: '登录没有完成',
    noPlan:
      '已登录 ChatGPT，但未授权 Codex 使用 ChatGPT 套餐：在设置里再点一次 Continue with ChatGPT 并允许，或改用 API key',
    noAccount: '找不到这个账号的登录记录',
    authTimeout: '授权超时：10 分钟内没有在 OpenAI 页面上完成，请重新登录',
    noPort: (message: string | number | null | undefined) => `无法打开本机登录回调端口：${message}`,
    loginOver: '这次登录已经结束，请回到工作台重新登录',
    alreadyDone: '这次登录已完成',
    pasteNotCallback: '不是这次登录的回调地址：要粘 http://127.0.0.1 开头、含 /auth/callback 的那一整段',
    pasteWrongState: '这个地址不属于这次登录，请粘这次授权后跳到的地址',
    pasteNoLogin: '没有正在进行的登录，请重新点 Continue with ChatGPT',
    pasteExpired: '这次登录已过期（超过 10 分钟），请重新登录',
    wrongCallback: '这个回调不属于正在进行的登录',
    closePage: '可关闭这页，回到工作台',
    cancelled: '已在 OpenAI 页面取消授权；使用时再点 Continue with ChatGPT',
    notAuthorized: (error: string | number | null | undefined) => `OpenAI 没有完成授权（${error}），请重新登录`,
    registrationMismatch: 'OpenAI 返回的应用注册和这个账号的不一致，没有改动已存的登录；请重新登录',
    registrationIncomplete: 'OpenAI 的注册没有完成，请重新登录',
    noIdentity: 'OpenAI 没有返回账号身份，请重新登录',
    badTokenType: 'OpenAI 返回的令牌类型不对，请重新登录',
    otherAccount: '这次登录的是另一个 ChatGPT 账号；要加这个账号，请用"添加账号"登录，已存的登录没有改动',
    noPlanLater: '已登录 ChatGPT，但未授权 Codex 使用 ChatGPT 套餐；使用时再点一次 Continue with ChatGPT 并允许',
    unreachable: '无法连接 OpenAI 登录服务，请稍后重试',
    revoked: (codexLoginLost: string | number | null | undefined) =>
      `${codexLoginLost}：ChatGPT 不再接受这个登录（在 ChatGPT 设置中已断开应用，或长期未使用已过期），请在设置里重新登录`,
    unregistered: (codexLoginLost: string | number | null | undefined) =>
      `${codexLoginLost}：OpenAI 不识别这个应用注册，请在设置里删除这个账号后重新登录`,
    codeExpired: '授权码已经失效，请重新登录',
    unavailable: 'OpenAI 的登录服务暂时不可用，请稍后再试',
    rejected: (status: string | number | null | undefined) => `OpenAI 没有接受这次登录（${status}）`,
    incompleteTokens: 'OpenAI 返回的令牌不完整，请重新登录',
    badConfig: 'OpenAI 登录服务配置不匹配，未完成登录',
    noKeys: '获取 OpenAI 签名公钥失败，请稍后重试',
    badIdentity: 'OpenAI 返回的账号身份格式不对，请重新登录',
    unknownAlgorithm: 'OpenAI 返回的账号身份签名方式不受支持',
    noKeyForIdentity: '无法校验 OpenAI 返回的账号身份（未找到签名公钥），请重新登录',
    badSignature: '无法校验 OpenAI 返回的账号身份，请重新登录',
    expired: (codexLoginLost: string | number | null | undefined) =>
      `${codexLoginLost}：登录已过期，请在设置里重新登录`,
    refreshFailed: (message: string | number | null | undefined) =>
      `续期 ChatGPT 登录失败（${message}），请稍后重新发送`,
    badRefresh: (codexLoginLost: string | number | null | undefined) =>
      `${codexLoginLost}：OpenAI 返回的续期结果不对，请在设置里重新登录`,
    refused: (codexLoginLost: string | number | null | undefined) =>
      `${codexLoginLost}：ChatGPT 拒绝这个登录（可能在 ChatGPT 设置里已断开应用），请在设置里重新登录`,
    revokeUnconfirmed:
      '已在本机退出，但未能确认 OpenAI 端已撤销授权：请到 ChatGPT 设置 → Security and login → Sign in with ChatGPT 断开这个应用',
    keyEmpty: 'API key 不能为空',
    keyFormat: 'API key 的格式不对',
    noKey: '还没有填 API key',
  },
  en: {
    signedOut: 'Codex is not signed in',
    loginLost: 'Codex sign-in expired',
    signInHint: 'In Settings › Codex, click Continue with ChatGPT to sign in, or enter an API key',
    signedOutHint: (
      codexSignedOut: string | number | null | undefined,
      codexSignInHint: string | number | null | undefined,
    ) => `${codexSignedOut}: ${codexSignInHint}`,
    done: 'Signed in',
    notDone: 'Sign-in not completed',
    noPlan:
      "Signed in to ChatGPT, but Codex wasn't allowed to use the ChatGPT plan. Click Continue with ChatGPT in Settings again and allow it, or use an API key",
    noAccount: 'No sign-in found for this account',
    authTimeout: "Authorization timed out: it wasn't completed on the OpenAI page within 10 minutes. Sign in again",
    noPort: (message: string | number | null | undefined) => `Can't open the local sign-in callback port: ${message}`,
    loginOver: 'This sign-in has ended. Go back to the console and sign in again',
    alreadyDone: 'This sign-in is already complete',
    pasteNotCallback:
      "That isn't this sign-in's callback address. Paste the whole address that starts with http://127.0.0.1 and contains /auth/callback",
    pasteWrongState:
      "That address doesn't belong to this sign-in. Paste the address you landed on after this authorization",
    pasteNoLogin: 'No sign-in in progress. Click Continue with ChatGPT again',
    pasteExpired: 'This sign-in expired (over 10 minutes). Sign in again',
    wrongCallback: "This callback doesn't belong to a sign-in in progress",
    closePage: 'Close this page and return to the console',
    cancelled: 'Authorization was cancelled on the OpenAI page. Click Continue with ChatGPT to sign in',
    notAuthorized: (error: string | number | null | undefined) =>
      `OpenAI didn't complete the authorization (${error}). Sign in again`,
    registrationMismatch:
      "The app registration from OpenAI doesn't match this account, so the saved sign-in was not changed. Sign in again",
    registrationIncomplete: "OpenAI registration didn't complete. Sign in again",
    noIdentity: "OpenAI didn't return an account identity. Sign in again",
    badTokenType: 'OpenAI returned the wrong token type. Sign in again',
    otherAccount:
      'This sign-in is for another ChatGPT account. Use "Add account" to add it. The saved sign-in was not changed',
    noPlanLater:
      "Signed in to ChatGPT, but Codex wasn't allowed to use the ChatGPT plan. To use it, click Continue with ChatGPT again and allow it",
    unreachable: "Can't connect to the OpenAI sign-in service. Try again later",
    revoked: (codexLoginLost: string | number | null | undefined) =>
      `${codexLoginLost}: ChatGPT no longer accepts this sign-in (the app was disconnected in ChatGPT settings, or it expired from disuse). Sign in again in Settings`,
    unregistered: (codexLoginLost: string | number | null | undefined) =>
      `${codexLoginLost}: OpenAI doesn't recognize this app's registration. Remove the account in Settings and sign in again`,
    codeExpired: 'The authorization code expired. Sign in again',
    unavailable: 'The OpenAI sign-in service is temporarily unavailable. Try again later',
    rejected: (status: string | number | null | undefined) => `OpenAI didn't accept this sign-in (${status})`,
    incompleteTokens: 'OpenAI returned incomplete tokens. Sign in again',
    badConfig: "The OpenAI sign-in service configuration doesn't match, so sign-in failed",
    noKeys: "Can't get OpenAI's signing keys. Try again later",
    badIdentity: 'OpenAI returned an account identity in the wrong format. Sign in again',
    unknownAlgorithm: 'OpenAI signed the account identity with an unknown method',
    noKeyForIdentity: "Can't verify the account identity from OpenAI (signing key not found). Sign in again",
    badSignature: "Can't verify the account identity from OpenAI. Sign in again",
    expired: (codexLoginLost: string | number | null | undefined) =>
      `${codexLoginLost}: the sign-in expired. Sign in again in Settings`,
    refreshFailed: (message: string | number | null | undefined) =>
      `Renewing the ChatGPT sign-in failed (${message}). Send again later`,
    badRefresh: (codexLoginLost: string | number | null | undefined) =>
      `${codexLoginLost}: OpenAI returned an invalid renewal. Sign in again in Settings`,
    refused: (codexLoginLost: string | number | null | undefined) =>
      `${codexLoginLost}: ChatGPT refused this sign-in (the app may have been disconnected in ChatGPT settings). Sign in again in Settings`,
    revokeUnconfirmed:
      "Signed out on this machine, but OpenAI's revocation couldn't be confirmed. Disconnect this app in ChatGPT settings → Security and login → Sign in with ChatGPT",
    keyEmpty: 'API key cannot be empty',
    keyFormat: 'Invalid API key format',
    noKey: 'No API key entered yet',
  },
})
