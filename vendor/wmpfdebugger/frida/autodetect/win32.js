"use strict";

const RESULT_MESSAGE = "wmpf-offsets";
const ERROR_MESSAGE = "wmpf-offsets-error";

const asciiPattern = (value) =>
    Array.from(value)
        .map((character) => character.charCodeAt(0).toString(16).padStart(2, "0"))
        .join(" ");

const toOffset = (module, address) => address.sub(module.base).toUInt32();

const toHex = (value) => `0x${value.toString(16)}`;

const findSection = (module, name) => {
    const section = module.enumerateSections().find((item) => item.name === name);
    if (section === undefined) {
        throw new Error(`${name} section not found in ${module.name}`);
    }
    return section;
};

const loadFunctions = (module) => {
    const section = findSection(module, ".pdata");
    const bytes = section.address.readByteArray(section.size);
    if (bytes === null) {
        throw new Error("unable to read .pdata");
    }

    const view = new DataView(bytes);
    const functions = [];
    for (let offset = 0; offset + 12 <= view.byteLength; offset += 12) {
        const begin = view.getUint32(offset, true);
        const end = view.getUint32(offset + 4, true);
        if (begin !== 0 && begin < end && end <= module.size) {
            functions.push({ begin, end });
        }
    }

    if (functions.length === 0) {
        throw new Error("no functions found in .pdata");
    }
    return functions;
};

const findFunction = (functions, address) => {
    let low = 0;
    let high = functions.length - 1;
    while (low <= high) {
        const middle = (low + high) >>> 1;
        const candidate = functions[middle];
        if (address < candidate.begin) {
            high = middle - 1;
        } else if (address >= candidate.end) {
            low = middle + 1;
        } else {
            return candidate;
        }
    }
    return null;
};

const findStringMatches = (module, value) => {
    const matches = [];
    const sections = module
        .enumerateSections()
        .filter((section) => section.name !== ".text" && section.name !== ".pdata");

    for (const section of sections) {
        try {
            for (const match of Memory.scanSync(
                section.address,
                section.size,
                asciiPattern(value),
            )) {
                matches.push({ address: match.address, section });
            }
        } catch (_) {
            // Some PE sections may not be readable after being mapped.
        }
    }

    if (matches.length === 0) {
        throw new Error(`string not found: ${value}`);
    }
    return matches;
};

const findContainingStringRanges = (module, value) =>
    findStringMatches(module, value).map(({ address, section }) => {
        let start = address;
        const lowerBound = section.address;
        for (let count = 0; count < 4096 && start.compare(lowerBound) > 0; count++) {
            if (start.sub(1).readU8() === 0) {
                break;
            }
            start = start.sub(1);
        }
        return { start: toOffset(module, start), end: toOffset(module, address) };
    });

const scan = (address, size, pattern, onMatch) =>
    new Promise((resolve, reject) => {
        Memory.scan(address, size, pattern, {
            onMatch(match) {
                onMatch(match);
            },
            onError(reason) {
                reject(new Error(reason));
            },
            onComplete() {
                resolve();
            },
        });
    });

const targetMatches = (target, ranges) =>
    ranges.some((range) => target >= range.start && target <= range.end);

const findXrefFunctions = async (module, functions) => {
    const targets = {
        cdp: findStringMatches(module, "SendToClientFilter").map(({ address }) => {
            const offset = toOffset(module, address);
            return { start: offset, end: offset };
        }),
        loadFile: findContainingStringRanges(module, "applet_index_container.cc"),
        loadName: findContainingStringRanges(
            module,
            "AppletIndexContainer::OnLoadStart(bool",
        ),
    };
    const results = {
        cdp: new Set(),
        loadFile: new Set(),
        loadName: new Set(),
    };

    // Scan the opcode prefix because Frida match patterns cannot end in
    // wildcards. Keep only complete x64 RIP-relative LEA instructions below.
    const leaPatterns = ["48 8d", "4c 8d"];
    for (const range of module.enumerateRanges("r-x")) {
        for (const pattern of leaPatterns) {
            await scan(range.base, range.size, pattern, (address) => {
                if (address.add(7).compare(range.base.add(range.size)) > 0) {
                    return;
                }
                if ((address.add(2).readU8() & 0xc7) !== 0x05) {
                    return;
                }
                const instructionOffset = toOffset(module, address);
                const target = instructionOffset + 7 + address.add(3).readS32();
                for (const name of Object.keys(targets)) {
                    if (!targetMatches(target, targets[name])) {
                        continue;
                    }
                    const owner = findFunction(functions, instructionOffset);
                    if (owner !== null) {
                        results[name].add(owner.begin);
                    }
                }
            });
        }
    }
    return results;
};

const requireUnique = (name, values) => {
    const candidates = Array.from(values);
    if (candidates.length !== 1) {
        throw new Error(
            `${name}: expected one function, found ${candidates.length}` +
                (candidates.length === 0
                    ? ""
                    : ` (${candidates.map(toHex).join(", ")})`),
        );
    }
    return candidates[0];
};

const disassemble = (module, entry, maximumSize = entry.end - entry.begin) => {
    const instructions = [];
    const end = entry.begin + Math.min(entry.end - entry.begin, maximumSize);
    let offset = entry.begin;
    while (offset < end) {
        const instruction = Instruction.parse(module.base.add(offset));
        if (instruction.size <= 0 || offset + instruction.size > end) {
            break;
        }
        instructions.push(instruction);
        offset += instruction.size;
    }
    return instructions;
};

const directCallTarget = (module, instruction) => {
    if (instruction.mnemonic !== "call") {
        return null;
    }
    const match = instruction.opStr.match(/^(0x[0-9a-f]+)$/i);
    if (match === null) {
        return null;
    }
    const target = ptr(match[1]);
    if (
        target.compare(module.base) < 0 ||
        target.compare(module.base.add(module.size)) >= 0
    ) {
        return null;
    }
    return toOffset(module, target);
};

const findFirstCall = (module, entry) => {
    for (const instruction of disassemble(module, entry, 0x600)) {
        const target = directCallTarget(module, instruction);
        if (target !== null) {
            return target;
        }
    }
    throw new Error(`no direct call found in function ${toHex(entry.begin)}`);
};

// Multiple string-reference wrappers may share a single actual hook target.
// Resolve every wrapper; never pick an arbitrary reference or ignore failures.
const resolveCdpFilterTarget = (module, functions, parents) => {
    const targets = new Set();
    for (const offset of parents) {
        const entry = findFunction(functions, offset);
        if (entry === null) throw new Error(`no CDP parent boundary at ${toHex(offset)}`);
        const target = findFirstCall(module, entry);
        const callee = findFunction(functions, target);
        if (callee === null || callee.begin !== target) {
            throw new Error(`CDP target is not a function entry: ${toHex(target)}`);
        }
        targets.add(target);
    }
    return requireUnique('SendToClientFilter call target', targets);
};

// Conservative CFG-based register/pointer provenance analysis. No memory writes.
const traceSceneFlow = (instructions, entryOffset, initial) => {
    const byOffset=new Map(instructions.map((i,n)=>[i.offset,n]));
    const states=new Map([[entryOffset,initial]]), queue=[entryOffset];
    const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
    const reg=s=>{const x=s.trim().toLowerCase();if(/^(r(?:ax|bx|cx|dx|si|di|bp|sp|[89]|1[0-5]))$/.test(x))return x;const m=x.match(/^(e[abcd]x|[abcd][lh]|[sd]il|[sb]pl|e[sd]i|e[bsp]+|r(?:[89]|1[0-5])[dwb])$/);if(!m)return null;if(x[0]==='r')return x.slice(0,-1);if(/^[abcd][lh]$/.test(x))return 'r'+x[0]+'x';if(x.endsWith('il')||x.endsWith('pl'))return 'r'+x.slice(0,-1);return 'r'+x.slice(1);};
    const memory=s=>{const m=s.trim().match(/^(?:(qword|dword|word|byte) ptr\s+)?\[(r[a-z0-9]+)(?:\s*([+-])\s*(0x[0-9a-f]+|\d+))?\]$/i);if(!m)return null;return {width:m[1],base:reg(m[2]),disp:(m[3]==='-'?-1:1)*Number(m[4]||0)};};
    const append=(node,disp,kind='ptr')=>node?.kind==='ptr'?{path:[...node.path,node.add+disp],add:0,kind}:null;
    const calls=new Map(), comparisons=new Map();
    let steps=0;
    while(queue.length){
        if(++steps>instructions.length*100)throw new Error('Scene dataflow did not converge');
        const offset=queue.shift(),index=byOffset.get(offset);if(index===undefined)continue;
        const ins=instructions[index],before=states.get(offset),state={...before};
        const parts=ins.operands.split(',').map(s=>s.trim()),dest=reg(parts[0]||''),src=parts[1]||'';
        calls.delete(offset);comparisons.delete(offset);
        if(ins.mnemonic==='cmp'&&Number(src)===1101){
            const mem=memory(parts[0]);
            const node=mem?.width==='dword'?append(before[mem.base],mem.disp,'value'):before[reg(parts[0])];
            if(node?.kind==='value')comparisons.set(offset,node.path);
        }
        if(ins.mnemonic==='call'){
            if(ins.target!==null&&ins.target!==undefined&&before.rcx?.kind==='ptr')calls.set(offset,{target:ins.target,argument:before.rcx});
            for(const r of ['rax','rcx','rdx','r8','r9','r10','r11'])delete state[r];
        }else if(ins.mnemonic==='mov'&&dest){
            delete state[dest];
            const full=parts[0]===dest,mem=memory(src),alias=reg(src);
            if(full&&src===alias&&before[alias])state[dest]=before[alias];
            else if(mem&&(mem.width==='qword'||mem.width==='dword')){
                const node=append(before[mem.base],mem.disp,mem.width==='qword'?'ptr':'value');
                if(node&&(full||mem.width==='dword'))state[dest]=node;
            }
        }else if(ins.mnemonic==='lea'&&dest){
            delete state[dest];const mem=memory(src),node=mem&&before[mem.base];
            if(parts[0]===dest&&node?.kind==='ptr')state[dest]={...node,add:node.add+mem.disp};
        }else if(!['cmp','test','push','nop'].includes(ins.mnemonic)&&!ins.mnemonic.startsWith('j')){
            for(const r of ins.written||[]){const canonical=reg(r);if(canonical)delete state[canonical];}
            if(dest)delete state[dest];
        }
        let successors=[];
        if(ins.mnemonic==='jmp')successors=ins.branch===undefined?[]:[ins.branch];
        else if(ins.mnemonic.startsWith('ret')||['int3','ud2'].includes(ins.mnemonic))successors=[];
        else {if(index+1<instructions.length)successors.push(instructions[index+1].offset);if(ins.mnemonic.startsWith('j')&&ins.branch!==undefined)successors.push(ins.branch);}
        for(const next of successors){
            if(!byOffset.has(next))continue;
            const old=states.get(next);
            const merged=old?Object.fromEntries(Object.entries(old).filter(([r,n])=>state[r]&&same(n,state[r]))):state;
            if(!old||!same(old,merged)){states.set(next,merged);queue.push(next);}
        }
    }
    return {calls:[...calls.values()],comparisons:[...comparisons.values()]};
};
const sceneInstructions = (module, entry) => disassemble(module,entry).map(i=>{
    const branch=i.mnemonic.startsWith('j')&&/^0x[0-9a-f]+$/i.test(i.opStr)?toOffset(module,ptr(i.opStr)):undefined;
    return {offset:toOffset(module,i.address),mnemonic:i.mnemonic,operands:i.opStr,written:i.regsWritten||[],target:directCallTarget(module,i),branch};
});
const findSceneOffsets = (module, loadStart) => {
    if(loadStart.end-loadStart.begin>0x8000)throw new Error('OnLoadStart function is unexpectedly large');
    const root={rcx:{path:[],add:0,kind:'ptr'}};
    const caller=traceSceneFlow(sceneInstructions(module,loadStart),loadStart.begin,root);
    const candidates=new Map(),cache=new Map();
    for(const call of caller.calls){
        const entry=findFunction(functionsForScene(module),call.target);
        if(!entry||entry.begin!==call.target||entry.end-entry.begin>0x8000)continue;
        if(!cache.has(call.target))cache.set(call.target,traceSceneFlow(sceneInstructions(module,entry),entry.begin,root));
        for(const suffix of cache.get(call.target).comparisons){
            if(!suffix.length)continue;
            const path=[...call.argument.path,suffix[0]+call.argument.add,...suffix.slice(1)];
            if(path.length<2||path.length>12||path.some(n=>!Number.isInteger(n)||n<0||n>0x100000))continue;
            candidates.set(JSON.stringify(path),{path,callee:toHex(call.target)});
        }
    }
    send({type:'jh-scene-analysis',calls:caller.calls.length,analyzedFunctions:cache.size,candidates:[...candidates.values()]});
    if(candidates.size!==1)throw new Error(`expected one proven OnLoadStart scene chain, found ${candidates.size}; calls=${caller.calls.length}, analyzedFunctions=${cache.size}; see jh-scene-analysis`);
    return [...candidates.values()][0].path;
};
let cachedSceneFunctions;
const functionsForScene = module => cachedSceneFunctions||(cachedSceneFunctions=loadFunctions(module));

const detect = async () => {
    if (Process.platform !== "windows" || Process.arch !== "x64") {
        throw new Error("automatic offset detection currently requires Windows x64");
    }
    const module = Process.findModuleByName("flue.dll");
    if (module === null) {
        throw new Error("flue.dll is not loaded");
    }

    const functions = loadFunctions(module);
    const xrefs = await findXrefFunctions(module, functions);
    const loadFunctionsWithBothStrings = new Set(
        Array.from(xrefs.loadFile).filter((address) => xrefs.loadName.has(address)),
    );
    const loadStartOffset = requireUnique(
        "AppletIndexContainer::OnLoadStart",
        loadFunctionsWithBothStrings,
    );
    const cdpFilterOffset = resolveCdpFilterTarget(module, functions, xrefs.cdp);
    const loadStart = findFunction(functions, loadStartOffset);
    if (loadStart === null) {
        throw new Error("unable to resolve detected function boundaries");
    }

    return {
        LoadStartHookOffset: toHex(loadStart.begin),
        CDPFilterHookOffset: toHex(cdpFilterOffset),
        SceneOffsets: findSceneOffsets(module, loadStart),
    };
};

detect().then(
    (config) => send({ type: RESULT_MESSAGE, config }),
    (error) =>
        send({
            type: ERROR_MESSAGE,
            error: error && error.stack ? error.stack : String(error),
        }),
);
