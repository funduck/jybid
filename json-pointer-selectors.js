'use strict';

const { JsonPointer } = require('json-ptr');

//
//  Some json pointer additions (path with object selectors)
//

const toValue = (v, escaped) => {
    if (escaped) {
        return v.replace(/\\(\\|")/g, '$1');
    } else {
        if (v === 'true') {
            return true;
        }
        if (v === 'false') {
            return false;
        }
        if (v === 'null') {
            return null;
        }
        if (v === '') {
            return undefined;
        }
        if (v.match(/^-?[0-9]+$/)) {
            return parseInt(v, 10);
        }
        if (v.match(/^-?[0-9]+\.[0-9]*$/)) {
            return parseFloat(v);
        }
        return v;
    }
};

const toName = (n, escaped) => {
    if (escaped) {
        return n.replace(/\\(\\|")/g, '$1');
    } else {
        if (n === '') {
            return null;
        } else {
            return n;
        }
    }
};

// path: "/aaaaaaaa/[bb=bb]/ccc"
//        ^        ^       ^
// path = prefix + infix + suffix
const parseJsonPointer = (path) => {
    let pos = path.indexOf('[');
    let parse;
    do {
    
        if (pos === -1) {
            return {
                prefix: path,
                infix: '',
                suffix: ''
            };
        } else {
            if (pos === 0) {
                parse = true;
            } else {
                if (path.charAt(pos - 1) === '/') {
                    parse = true;
                } else {
                    pos = path.indexOf('[', pos + 1);
                }
            }
        }
    
        const parseStart = pos;
        while (parse) {
            const selector = [];

            do {
                let tail = path.substr(pos);
                let name = tail.match(/^\[([^"\/]*?)=/);
                let escaped;
                
                escaped = false;
                if (name == null) {
                    name = tail.match(/^\["((?:[^\\"]|\\"|\\\\)*?)"=/);
                    escaped = true;
                }
                if (name != null) {
                    pos += name[0].length;
                    name = toName(name[1], escaped);
                } else {
                    pos = path.indexOf('[', pos + 1);
                    parse = false;
                    break;
                }
                
                tail = path.substr(pos);
                escaped = false;
                let value = tail.match(/^([^"]*?)\]/);
                if (value == null) {
                    value = tail.match(/^"((?:[^\\"]|\\"|\\\\)*?)"\]/);
                    escaped = true;
                }
                
                if (value != null) {
                    pos += value[0].length;
                    value = toValue(value[1], escaped);
                } else {
                    pos = path.indexOf('[', pos);
                    parse = false;
                    break;
                }
                
                selector.push({key: name, value: value});
                
                const eos = pos >= path.length;
        
                /*eslint no-multi-spaces: ["error", { ignoreEOLComments: true }]*/
        
                if (eos || path.charAt(pos) === '/') {
                    if (eos) {
                        if (parseStart === 0) {                                 // [infix]
                            return {
                                prefix: '',                                     //  ''
                                infix: path.substr(0, pos),                     //  [infix]
                                suffix: '',                                     //  ''
                                selector: selector
                            };
                        } else {                                                // prefix/[infix]
                            return {
                                prefix: path.substr(0, parseStart - 1),         //  prefix
                                infix: path.substr(parseStart - 1),             //  /[infix]
                                suffix: '',                                     //  ''
                                selector: selector
                            };
                        }
                    } else {
                        if (parseStart === 0) {                                 // [infix]/suffix
                            return {
                                prefix: '',                                     //  ''
                                infix: path.substr(0, pos),                     //  [infix]
                                suffix: path.substr(pos),                       //  /suffix
                                selector: selector
                            };
                        } else {                                                // prefix/[infix]/suffix
                            return {
                                prefix: path.substr(0, parseStart - 1),         //  prefix
                                infix: path.substring(parseStart - 1, pos),     //  /[infix]
                                suffix: path.substr(pos),                       //  /suffix
                                selector: selector
                            };
                        }
                    }
                }
                
                /*eslint no-multi-spaces: ["error", { ignoreEOLComments: false }]*/
                
            } while (true);
        }
    
    } while (true);
}; 

const buildSelectorString = (selector) => {
    let path = '';
    for (let i = 0; i < selector.length; i++) {
        let key = selector[i].key;
        if (key != null) {
            key = '"' + key.replace(/(\\|")/g, '\\$1') + '"';
        } else {
            key = '';
        }
        
        let value = selector[i].value;
        if (value != null) {
            if (typeof value == 'string') {
                value = '"' + value.replace(/(\\|")/g, '\\$1') + '"';
            }
        } else {
            if (value === null) {
                value = 'null';
            } else {
                value = '';
            }
        }
        path += `[${key}=${value}]`;
    }
    return path;
};

const objectMatchesSelector = (obj, selector) => {
    let c;
    for (let i = 0; i < selector.length; i++) {
        c = selector[i];
        if (c.key != null && obj == null ||
            c.key != null && c.value != null && obj[c.key] !== c.value ||
            c.key != null && c.value == null && obj[c.key] == undefined ||
            c.key == null && c.value !== undefined && obj !== c.value
        ) {
            return false;
        }
    }
    return true;
};

const compilePointer = (source, path, allowNewLeaf = false) => {
    const re = parseJsonPointer(path);
    if (re.selector) {
        const arr = JsonPointer.get(source, re.prefix);
        if (Array.isArray(arr)) {
            let match = -1;
            for (let i = 0; i < arr.length; i++) {
                if (!objectMatchesSelector(arr[i], re.selector)) continue;
                if (match !== -1) {
                    throw new Error(`path ${path} compiles to selector that has multiple matches, it is forbidden`);
                }
                match = i;
            }
            if (match === -1) {
                throw new Error(`path ${path} compiles to selector that has no matches`);
            }
            return re.prefix + '/' + match + compilePointer(arr[match], re.suffix, allowNewLeaf);
        }
        // Outside an array, a selector-shaped key is a literal object member.
        if (re.suffix) {
            const prefix = re.prefix + re.infix;
            const child = JsonPointer.get(source, prefix);
            if (child != null) {
                return prefix + compilePointer(child, re.suffix, allowNewLeaf);
            }
        }
    }

    // A source must exist, even when its value is false, zero, null or ''.
    if (JsonPointer.get(source, path) !== undefined) {
        return path;
    }
    if (allowNewLeaf) {
        const parent = JsonPointer.get(source, path.slice(0, path.lastIndexOf('/')));
        if (parent !== null && typeof parent === 'object') {
            return path;
        }
    }
    throw new Error(`path ${path} compiles to selector that has no matches`);
};

/**
    @param {object} source - object to which patch will be applied
    @param {Array} patchOperations
    
    @return {Array} - JSON Patch
*/
const compileJsonPatch = (source, patchOperations) => {
    const res = [];
    for (let i = 0; i < patchOperations.length; i++) {
        const op = patchOperations[i];
        if (op.op === 'move' || op.op === 'copy') {
            const {from, to, path = to, ...rest} = op;
            if (typeof from !== 'string' || typeof path !== 'string') {
                throw new Error(`${op.op} requires both from and path`);
            }
            res.push({
                ...rest,
                from: compilePointer(source, from),
                path: compilePointer(source, path, true)
            });
        } else if (typeof op.path === 'string') {
            res.push({...op, path: compilePointer(source, op.path, op.op === 'add')});
        }
    }
    return res;
};

module.exports = { buildSelectorString, parseJsonPointer, objectMatchesSelector, compileJsonPatch };

