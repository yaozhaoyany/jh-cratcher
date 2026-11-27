import test from 'node:test';
import assert from 'node:assert/strict';
import {packDirectoryName} from '../scripts/pack-directory.mjs';
test('format pack number and name with a space, preserving Chinese',()=>{
 assert.equal(packDirectoryName('GD03','铁华挽歌'),'GD03 铁华挽歌');
 assert.equal(packDirectoryName('BT-25',' 双重革命 '),'BT-25 双重革命');
});
test('directory names cannot introduce subdirectories or Windows special characters',()=>{
 assert.equal(packDirectoryName('EX-13','A/B:C?'),'EX-13 A_B_C_');
 assert.throws(()=>packDirectoryName('GD03',''));
});
