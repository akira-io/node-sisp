import type { TokenCallbackPipe } from '../../../core/contracts/pipes';
import { runPipes } from '../pipeline';
import type { TokenCallbackContext } from './token-callback-context';

export class HandleTokenCallbackPipeline {
  constructor(private readonly pipes: readonly TokenCallbackPipe[]) {}

  async run(context: TokenCallbackContext): Promise<TokenCallbackContext> {
    return runPipes(context, this.pipes);
  }
}
