// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
/// @notice Local-only test fixture. Fixed 1:1 base-unit pricing, no market or real-value assets.
interface IMockToken { function transferFrom(address,address,uint256) external returns(bool); function transfer(address,uint256) external returns(bool); }
contract KareMockRouter {
    function getAmountIn(address tokenIn,address tokenOut,uint256 amountOut) external pure returns(uint256){require(tokenIn!=tokenOut && amountOut>0);return amountOut;}
    function swapExactOutput(address tokenIn,address tokenOut,uint256 amountOut,uint256 maxInput,address recipient) external returns(uint256){require(amountOut<=maxInput);require(IMockToken(tokenIn).transferFrom(msg.sender,address(this),amountOut));require(IMockToken(tokenOut).transfer(recipient,amountOut));return amountOut;}
}
