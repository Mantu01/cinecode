export const processStdout = (text: string): void => void process.stdout.write(text);

export const processStderr = (text: string): void => void process.stderr.write(text);

export const stderrIsTTY = (): boolean => process.stderr.isTTY === true;
